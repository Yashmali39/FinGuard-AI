"""Comprehensive pytest suite for FinGuard FastAPI ML Inference Service (Phase 3)."""

from __future__ import annotations

import asyncio
import json
import math
import time
from pathlib import Path

import joblib
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from ml.service.adapters.rf_adapter import BankingRandomForestAdapter, compute_file_sha256
from ml.service.app import create_app
from ml.service.config import MLServiceSettings, TRUSTED_ARTIFACT_MANIFEST
from ml.service.contracts.feature_contract import FEATURE_ORDER, FEATURE_SCHEMA_VERSION

MODELS_DIR = Path(__file__).resolve().parent.parent / "models"
MODEL_PATH = MODELS_DIR / "banking_fraud_pipeline.joblib"
META_PATH = MODELS_DIR / "banking_feature_meta.json"


def _default_settings(**overrides) -> MLServiceSettings:
    manifest = TRUSTED_ARTIFACT_MANIFEST["banking_rf_v1"]
    base = dict(
        host="127.0.0.1",
        port=5001,
        active_model_id="banking_rf_v1",
        internal_token=None,
        expected_model_sha256=manifest["expected_model_sha256"],
        expected_meta_sha256=manifest["expected_meta_sha256"],
        max_concurrent_inference=16,
        semaphore_timeout_sec=1.5,
        max_request_bytes=32768,
        enable_shap=True,
        model_path_override=None,
        meta_path_override=None,
    )
    base.update(overrides)
    return MLServiceSettings(**base)


SAMPLE_LOW_RISK = {
    "amount": 1250.0,
    "transactionType": "UPI",
    "hour": 14,
    "velocityLastHour": 0,
    "amountSumLastHour": 0.0,
    "isNewBeneficiary": 0,
    "deviceType": "Mobile",
    "isForeignIp": 0,
    "locationMismatch": 0,
}

SAMPLE_HIGH_RISK = {
    "amount": 240000.0,
    "transactionType": "RTGS",
    "hour": 2,
    "velocityLastHour": 4,
    "amountSumLastHour": 450000.0,
    "isNewBeneficiary": 1,
    "deviceType": "ATM",
    "isForeignIp": 1,
    "locationMismatch": 1,
}


def test_health_readiness_and_sanitized_metadata():
    app = create_app(settings=_default_settings())
    with TestClient(app) as client:
        live = client.get("/health/live")
        assert live.status_code == 200
        assert live.json()["status"] == "alive"

        ready = client.get("/health/ready")
        assert ready.status_code == 200
        ready_body = ready.json()
        assert ready_body["ready"] is True
        assert ready_body["integrityVerified"] is True
        assert ready_body["featureSchemaVersion"] == FEATURE_SCHEMA_VERSION

        health = client.get("/health")
        assert health.status_code == 200
        assert health.json()["status"] == "healthy"
        assert health.json()["modelVersion"] == "banking_fraud_v1.0"

        info = client.get("/model/info")
        assert info.status_code == 200
        info_body = info.json()
        assert info_body["modelName"] == "banking_fraud_rf"
        assert info_body["modelVersion"] == "banking_fraud_v1.0"
        assert info_body["calibratedProbability"] is False
        assert info_body["supportedCategories"]["deviceType"] == ["ATM", "Mobile", "POS", "Web"]
        # Ensure local filesystem paths are never leaked
        serialized = json.dumps(info_body)
        assert "/Users/" not in serialized
        assert ".joblib" not in serialized


def test_predictions_match_original_pipeline_outputs_and_case_sensitive_categories():
    original_pipeline = joblib.load(MODEL_PATH)
    app = create_app(settings=_default_settings())

    fixtures = [
        SAMPLE_LOW_RISK,
        SAMPLE_HIGH_RISK,
        {**SAMPLE_LOW_RISK, "deviceType": "Web", "transactionType": "NEFT", "amount": 48000.0},
        {**SAMPLE_HIGH_RISK, "deviceType": "POS", "transactionType": "CARD", "isForeignIp": 0},
    ]

    with TestClient(app) as client:
        for fx in fixtures:
            res = client.post("/predict", json=fx)
            assert res.status_code == 200
            body = res.json()

            assert body["success"] is True
            assert body["modelName"] == "banking_fraud_rf"
            assert body["modelVersion"] == "banking_fraud_v1.0"
            assert body["featureSchemaVersion"] == FEATURE_SCHEMA_VERSION
            assert body["evaluationSource"] == "ML"
            assert body["calibratedProbability"] is False
            # Python ML service must not enforce authorization decisions
            assert "decision" not in body

            expected_prob = float(
                original_pipeline.predict_proba(pd.DataFrame([fx])[list(FEATURE_ORDER)])[0][1]
            )
            assert abs(body["fraudProbability"] - round(expected_prob, 6)) <= 1e-6
            assert abs(body["rawRiskScore"] - round(expected_prob * 100.0, 4)) <= 1e-4
            assert body["riskScore"] == int(round(expected_prob * 100.0))


def test_feature_contract_rejects_unsupported_device_types_missing_and_malformed_inputs():
    app = create_app(settings=_default_settings())
    with TestClient(app) as client:
        # Unsupported external categories Desktop / Tablet must be rejected rather than remapped
        for bad_device in ("Desktop", "Tablet", "mobile", "pos", "atm"):
            res = client.post("/predict", json={**SAMPLE_LOW_RISK, "deviceType": bad_device})
            assert res.status_code == 422
            assert res.json()["errorCode"] == "MODEL_FEATURE_UNSUPPORTED_CATEGORY"

        # Missing required fields (e.g., isForeignIp or locationMismatch omitted/null)
        missing = dict(SAMPLE_LOW_RISK)
        del missing["isForeignIp"]
        res_missing = client.post("/predict", json=missing)
        assert res_missing.status_code == 422

        res_null = client.post("/predict", json={**SAMPLE_LOW_RISK, "locationMismatch": None})
        assert res_null.status_code == 422

        # Out-of-range numeric values
        res_neg = client.post("/predict", json={**SAMPLE_LOW_RISK, "amount": -100})
        assert res_neg.status_code == 422
        assert res_neg.json()["errorCode"] == "FEATURE_OUT_OF_RANGE"

        # Boolean masquerading as integer
        res_bool = client.post("/predict", json={**SAMPLE_LOW_RISK, "isForeignIp": True})
        assert res_bool.status_code == 422
        assert res_bool.json()["errorCode"] == "INVALID_FEATURE_TYPE"

        # Extra unexpected field
        res_extra = client.post("/predict", json={**SAMPLE_LOW_RISK, "paymentOutcome": "SETTLED"})
        assert res_extra.status_code == 422
        assert res_extra.json()["errorCode"] == "UNKNOWN_FEATURE_FIELDS"

        # Non-finite NaN JSON / malformed body
        res_nan = client.post(
            "/predict",
            content=b'{"amount": NaN, "transactionType": "UPI", "hour": 12, "velocityLastHour": 0, "amountSumLastHour": 0, "isNewBeneficiary": 0, "deviceType": "Mobile", "isForeignIp": 0, "locationMismatch": 0}',
            headers={"Content-Type": "application/json"},
        )
        assert res_nan.status_code == 422

        res_bad_json = client.post(
            "/predict",
            content=b"{not-json",
            headers={"Content-Type": "application/json"},
        )
        assert res_bad_json.status_code == 400
        assert res_bad_json.json()["errorCode"] == "MALFORMED_JSON"


def test_shap_explanations_reconstruction_direction_and_failure_isolation():
    app = create_app(settings=_default_settings(enable_shap=True))
    with TestClient(app) as client:
        t0 = time.perf_counter()
        res = client.post("/predict", json=SAMPLE_HIGH_RISK)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        assert res.status_code == 200
        body = res.json()

        assert body["explanationStatus"] == "AVAILABLE"
        expl = body["explanations"]
        assert expl is not None
        assert expl["method"] == "TREESHAP"
        assert expl["outputScale"] == "PROBABILITY_CONTRIBUTION_RELATIVE_TO_BASELINE"
        assert expl["reconstructionError"] < 1e-4
        assert abs((expl["baseValue"] + sum(c["contribution"] for c in expl["topContributors"])) - body["fraudProbability"]) < 1e-3
        assert len(expl["topContributors"]) == len(FEATURE_ORDER)
        assert {c["feature"] for c in expl["topContributors"]} == set(FEATURE_ORDER)
        assert all(c["direction"] in {"INCREASES_RISK", "DECREASES_RISK", "NEUTRAL"} for c in expl["topContributors"])
        assert elapsed_ms < 2000.0

        # Simulate SHAP runtime failure cleanly without breaking prediction
        adapter = app.state.adapter
        orig_explainer = adapter._explainer

        class FailingExplainer:
            expected_value = [0.5, 0.5]

            def shap_values(self, _x):
                raise RuntimeError("Simulated SHAP failure")

        adapter._explainer = FailingExplainer()
        try:
            res_degraded = client.post("/predict", json=SAMPLE_HIGH_RISK)
            assert res_degraded.status_code == 200
            degraded_body = res_degraded.json()
            assert degraded_body["explanationStatus"] == "FAILED"
            assert degraded_body["explanations"] is None
            assert degraded_body["riskScore"] == body["riskScore"]
        finally:
            adapter._explainer = orig_explainer


def test_artifact_integrity_missing_and_incompatible_metadata_prevent_readiness(tmp_path: Path, monkeypatch):
    # 1) Checksum mismatch blocks deserialization BEFORE joblib.load is called
    load_called = False

    def spy_load(*_args, **_kwargs):
        nonlocal load_called
        load_called = True
        raise AssertionError("joblib.load must not be called when SHA-256 verification fails")

    monkeypatch.setattr(joblib, "load", spy_load)

    bad_hash_app = create_app(
        settings=_default_settings(expected_model_sha256="0" * 64)
    )
    with TestClient(bad_hash_app) as client:
        ready = client.get("/health/ready")
        assert ready.status_code == 503
        assert ready.json()["ready"] is False
        assert ready.json()["errorCode"] == "MODEL_NOT_READY"

        pred = client.post("/predict", json=SAMPLE_LOW_RISK)
        assert pred.status_code == 503
        assert load_called is False

    monkeypatch.undo()

    # 2) Missing artifact file prevents readiness
    missing_app = create_app(
        settings=_default_settings(model_path_override=tmp_path / "does_not_exist.joblib")
    )
    with TestClient(missing_app) as client:
        assert client.get("/health/ready").status_code == 503
        assert client.get("/health").status_code == 503

    # 3) Incompatible metadata (e.g. altered feature list) blocks readiness
    bad_meta_path = tmp_path / "bad_meta.json"
    bad_meta = json.loads(META_PATH.read_text(encoding="utf-8"))
    bad_meta["allFeatures"] = ["unknown_extra_col"]
    bad_meta_path.write_text(json.dumps(bad_meta), encoding="utf-8")
    bad_meta_sha = compute_file_sha256(bad_meta_path)

    incompat_app = create_app(
        settings=_default_settings(
            meta_path_override=bad_meta_path,
            expected_meta_sha256=bad_meta_sha,
        )
    )
    with TestClient(incompat_app) as client:
        ready = client.get("/health/ready")
        assert ready.status_code == 503
        assert ready.json()["ready"] is False


def test_internal_token_and_non_loopback_guard():
    # Non-loopback without internal token must raise at app construction
    with pytest.raises(RuntimeError):
        create_app(settings=_default_settings(host="0.0.0.0", internal_token=None))

    token = "internal-ml-secret-token-phase3-test"
    protected_app = create_app(settings=_default_settings(internal_token=token))
    with TestClient(protected_app) as client:
        # /health/live & /health/ready remain accessible for orchestrator probes without secrets
        assert client.get("/health/live").status_code == 200
        assert client.get("/health/ready").status_code == 200

        # /model/info & /predict require X-ML-Internal-Token when configured
        assert client.get("/model/info").status_code == 401
        assert client.post("/predict", json=SAMPLE_LOW_RISK).status_code == 401
        assert client.post(
            "/predict",
            json=SAMPLE_LOW_RISK,
            headers={"X-ML-Internal-Token": "wrong-token"},
        ).status_code == 401

        ok = client.post(
            "/predict",
            json=SAMPLE_LOW_RISK,
            headers={"X-ML-Internal-Token": token},
        )
        assert ok.status_code == 200


def test_bounded_concurrency_rejects_excess_backlog_cleanly():
    class SlowAdapter(BankingRandomForestAdapter):
        def predict(self, normalized_features, feature_df):
            time.sleep(0.25)
            return super().predict(normalized_features, feature_df)

    manifest = TRUSTED_ARTIFACT_MANIFEST["banking_rf_v1"]
    slow_adapter = SlowAdapter(
        model_path=MODEL_PATH,
        meta_path=META_PATH,
        expected_model_sha256=manifest["expected_model_sha256"],
        expected_meta_sha256=manifest["expected_meta_sha256"],
        enable_shap=False,
    )
    constrained_app = create_app(
        settings=_default_settings(max_concurrent_inference=1, semaphore_timeout_sec=0.05),
        adapter=slow_adapter,
    )

    with TestClient(constrained_app) as client:
        import concurrent.futures

        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(client.post, "/predict", json=SAMPLE_LOW_RISK)
            time.sleep(0.03)
            f2 = pool.submit(client.post, "/predict", json=SAMPLE_LOW_RISK)
            r1 = f1.result()
            r2 = f2.result()

        statuses = sorted([r1.status_code, r2.status_code])
        assert statuses == [200, 503]
        busy_resp = r1 if r1.status_code == 503 else r2
        assert busy_resp.json()["errorCode"] == "ML_INFERENCE_BUSY"


def test_shap_reconstruction_tolerance_dimensions_and_finite_validation():
    import numpy as np

    app = create_app(settings=_default_settings(enable_shap=True))
    with TestClient(app) as client:
        baseline = client.post("/predict", json=SAMPLE_HIGH_RISK)
        assert baseline.status_code == 200
        baseline_body = baseline.json()
        assert baseline_body["explanationStatus"] == "AVAILABLE"
        assert baseline_body["explanations"]["reconstructionError"] <= 1e-4

        adapter = app.state.adapter
        orig_explainer = adapter._explainer
        orig_preprocessor = adapter._pipeline.named_steps["preprocessor"]
        transformed_cols = list(orig_preprocessor.get_feature_names_out())

        # 1) Excessive reconstruction error (> 1e-4) -> explanationStatus=FAILED, prediction preserved
        class DriftedExplainer:
            expected_value = [0.5, 0.5]

            def shap_values(self, x):
                arr = np.zeros((1, x.shape[1], 2), dtype=float)
                return arr

        adapter._explainer = DriftedExplainer()
        try:
            drifted = client.post("/predict", json=SAMPLE_HIGH_RISK)
            assert drifted.status_code == 200
            d_body = drifted.json()
            assert d_body["explanationStatus"] == "FAILED"
            assert d_body["explanations"] is None
            assert d_body["riskScore"] == baseline_body["riskScore"]
            assert d_body["fraudProbability"] == baseline_body["fraudProbability"]
        finally:
            adapter._explainer = orig_explainer

        # 2) Incompatible contribution dimension count -> FAILED, prediction preserved
        class BadDimExplainer:
            expected_value = [0.5, 0.5]

            def shap_values(self, x):
                return np.zeros((1, max(1, x.shape[1] - 2), 2), dtype=float)

        adapter._explainer = BadDimExplainer()
        try:
            bad_dim = client.post("/predict", json=SAMPLE_HIGH_RISK)
            assert bad_dim.status_code == 200
            b_body = bad_dim.json()
            assert b_body["explanationStatus"] == "FAILED"
            assert b_body["explanations"] is None
            assert b_body["riskScore"] == baseline_body["riskScore"]
        finally:
            adapter._explainer = orig_explainer

        # 3) Non-finite (NaN) SHAP contribution -> FAILED, prediction preserved
        class NaNExplainer:
            expected_value = [0.5, 0.5]

            def shap_values(self, _x):
                arr = np.zeros((1, len(transformed_cols), 2), dtype=float)
                arr[0, 0, 1] = float("nan")
                return arr

        adapter._explainer = NaNExplainer()
        try:
            nan_res = client.post("/predict", json=SAMPLE_HIGH_RISK)
            assert nan_res.status_code == 200
            n_body = nan_res.json()
            assert n_body["explanationStatus"] == "FAILED"
            assert n_body["explanations"] is None
            assert n_body["riskScore"] == baseline_body["riskScore"]
        finally:
            adapter._explainer = orig_explainer

        # 4) Non-finite base value -> FAILED, prediction preserved
        class NaNBaseExplainer:
            expected_value = [0.5, float("inf")]

            def shap_values(self, _x):
                return np.zeros((1, len(transformed_cols), 2), dtype=float)

        adapter._explainer = NaNBaseExplainer()
        try:
            inf_res = client.post("/predict", json=SAMPLE_HIGH_RISK)
            assert inf_res.status_code == 200
            i_body = inf_res.json()
            assert i_body["explanationStatus"] == "FAILED"
            assert i_body["explanations"] is None
            assert i_body["riskScore"] == baseline_body["riskScore"]
        finally:
            adapter._explainer = orig_explainer
