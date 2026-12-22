"""Concrete Random Forest model adapter wrapping existing frozen Phase 1/2 pipeline."""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import math
import time
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from ml.service.adapters.base import (
    BaseModelAdapter,
    ModelAdapterError,
    ModelCompatibilityError,
    ModelIntegrityError,
)
from ml.service.contracts.feature_contract import (
    CATEGORICAL_FEATURES,
    FEATURE_CONTRACT_SPEC,
    FEATURE_ORDER,
    FEATURE_SCHEMA_VERSION,
    NUMERIC_FEATURES,
    SUPPORTED_DEVICE_TYPES,
    SUPPORTED_TRANSACTION_TYPES,
    validate_and_normalize_features,
)

try:
    import shap
except Exception:  # pragma: no cover - optional runtime isolation
    shap = None

logger = logging.getLogger("finguard.ml.adapter.rf")

# Maximum acceptable absolute probability discrepancy between RandomForest.predict_proba
# and TreeSHAP baseline + sum(feature contributions) before rejecting the explanation.
SHAP_RECONSTRUCTION_TOLERANCE = 1e-4


def compute_file_sha256(file_path: Path) -> str:
    hasher = hashlib.sha256()
    with open(file_path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            hasher.update(chunk)
    return hasher.hexdigest().lower()


class BankingRandomForestAdapter(BaseModelAdapter):
    """Adapter for frozen RandomForest pipeline (banking_fraud_pipeline.joblib)."""

    def __init__(
        self,
        *,
        model_id: str = "banking_rf_v1",
        model_name: str = "banking_fraud_rf",
        model_path: Path,
        meta_path: Path,
        expected_model_sha256: str | None,
        expected_meta_sha256: str | None,
        enable_shap: bool = True,
    ):
        self._model_id = model_id
        self._model_name = model_name
        self._model_path = Path(model_path)
        self._meta_path = Path(meta_path)
        self._expected_model_sha256 = (expected_model_sha256 or "").strip().lower()
        self._expected_meta_sha256 = (expected_meta_sha256 or "").strip().lower()
        self._enable_shap = enable_shap

        self._pipeline: Any = None
        self._meta: dict[str, Any] | None = None
        self._explainer: Any = None
        self._fraud_class_idx: int = 1
        self._actual_model_sha256: str | None = None
        self._actual_meta_sha256: str | None = None
        self._integrity_verified: bool = False
        self._compatible: bool = False
        self._ready: bool = False
        self._load_error: str | None = None
        self._shap_init_error: str | None = None

    def load(self) -> None:
        self._ready = False
        self._integrity_verified = False
        self._compatible = False
        self._pipeline = None
        self._meta = None
        self._explainer = None
        self._load_error = None
        self._shap_init_error = None

        if not self._expected_model_sha256 or not self._expected_meta_sha256:
            self._load_error = "Artifact integrity manifest is missing expected SHA-256 digests."
            raise ModelIntegrityError("MISSING_ARTIFACT_MANIFEST", self._load_error)

        if not self._model_path.is_file() or not self._meta_path.is_file():
            self._load_error = "Required model or metadata artifact file is missing."
            raise ModelIntegrityError("MISSING_MODEL_ARTIFACT", self._load_error)

        # Mandatory cryptographic integrity check BEFORE deserialization (joblib / pickle)
        actual_model_hash = compute_file_sha256(self._model_path)
        actual_meta_hash = compute_file_sha256(self._meta_path)

        if not hmac.compare_digest(actual_model_hash, self._expected_model_sha256):
            self._load_error = "Model artifact failed SHA-256 integrity verification before load."
            raise ModelIntegrityError("MODEL_ARTIFACT_CHECKSUM_MISMATCH", self._load_error)

        if not hmac.compare_digest(actual_meta_hash, self._expected_meta_sha256):
            self._load_error = "Model metadata artifact failed SHA-256 integrity verification before load."
            raise ModelIntegrityError("META_ARTIFACT_CHECKSUM_MISMATCH", self._load_error)

        self._actual_model_sha256 = actual_model_hash
        self._actual_meta_sha256 = actual_meta_hash
        self._integrity_verified = True

        try:
            with open(self._meta_path, "r", encoding="utf-8") as fh:
                meta = json.load(fh)
            pipeline = joblib.load(self._model_path)
        except Exception as exc:
            self._load_error = "Failed to deserialize verified ML artifacts."
            raise ModelAdapterError("MODEL_LOAD_FAILED", self._load_error) from exc

        self._validate_loaded_compatibility(meta, pipeline)
        self._meta = meta
        self._pipeline = pipeline
        self._compatible = True

        if self._enable_shap and shap is not None:
            try:
                classifier = pipeline.named_steps["classifier"]
                self._explainer = shap.TreeExplainer(classifier)
            except Exception:  # pragma: no cover - degraded explanation guard
                self._explainer = None
                self._shap_init_error = "SHAP explainer could not be initialized for loaded trees."
                logger.warning(self._shap_init_error)
        elif self._enable_shap and shap is None:
            self._shap_init_error = "SHAP library is not available in Python runtime."

        self._ready = True
        logger.info(
            "Loaded adapter '%s' (%s) schema=%s sha256=%s... shap=%s",
            self._model_id,
            self.model_version,
            FEATURE_SCHEMA_VERSION,
            actual_model_hash[:12],
            self._explainer is not None,
        )

    def _validate_loaded_compatibility(self, meta: dict[str, Any], pipeline: Any) -> None:
        if not isinstance(meta, dict):
            self._load_error = "Model metadata payload is malformed."
            raise ModelCompatibilityError("INCOMPATIBLE_MODEL_METADATA", self._load_error)

        if meta.get("modelType") != "RandomForestClassifier":
            self._load_error = "Unsupported modelType in metadata for BankingRandomForestAdapter."
            raise ModelCompatibilityError("INCOMPATIBLE_MODEL_TYPE", self._load_error)

        if list(meta.get("allFeatures", [])) != list(FEATURE_ORDER):
            self._load_error = "Model metadata features do not match versioned feature contract."
            raise ModelCompatibilityError("INCOMPATIBLE_FEATURE_CONTRACT", self._load_error)

        if not hasattr(pipeline, "named_steps") or "preprocessor" not in pipeline.named_steps or "classifier" not in pipeline.named_steps:
            self._load_error = "Loaded pipeline does not expose expected preprocessor and classifier steps."
            raise ModelCompatibilityError("INCOMPATIBLE_PIPELINE_STRUCTURE", self._load_error)

        clf = pipeline.named_steps["classifier"]
        classes = list(getattr(clf, "classes_", []))
        if 1 not in classes:
            self._load_error = "Loaded classifier does not expose positive fraud class label '1'."
            raise ModelCompatibilityError("INCOMPATIBLE_CLASS_LABELS", self._load_error)
        self._fraud_class_idx = classes.index(1)

        preprocessor = pipeline.named_steps["preprocessor"]
        cat_encoder = preprocessor.named_transformers_.get("cat")
        if cat_encoder is None or not hasattr(cat_encoder, "categories_") or len(cat_encoder.categories_) < 2:
            self._load_error = "Loaded preprocessor categorical encoder categories are unavailable."
            raise ModelCompatibilityError("INCOMPATIBLE_PREPROCESSOR", self._load_error)

        trained_tx_types = tuple(cat_encoder.categories_[0])
        trained_device_types = tuple(cat_encoder.categories_[1])
        if trained_tx_types != SUPPORTED_TRANSACTION_TYPES or trained_device_types != SUPPORTED_DEVICE_TYPES:
            self._load_error = "Loaded model categorical vocabularies do not match feature contract."
            raise ModelCompatibilityError("INCOMPATIBLE_CATEGORY_VOCABULARY", self._load_error)

    @property
    def model_version(self) -> str:
        if isinstance(self._meta, dict) and isinstance(self._meta.get("version"), str):
            return self._meta["version"]
        return "unknown"

    def is_ready(self) -> bool:
        return bool(self._ready and self._integrity_verified and self._compatible and self._pipeline is not None)

    def validate_features(self, raw_payload: dict[str, Any]) -> tuple[dict[str, Any], pd.DataFrame]:
        normalized = validate_and_normalize_features(raw_payload)
        feature_df = pd.DataFrame([normalized])[list(FEATURE_ORDER)]
        return normalized, feature_df

    def predict(
        self,
        normalized_features: dict[str, Any],
        feature_df: pd.DataFrame,
    ) -> dict[str, Any]:
        if not self.is_ready():
            raise ModelAdapterError("MODEL_NOT_READY", self._load_error or "Model adapter is not ready.")

        t0 = time.perf_counter()
        probs = self._pipeline.predict_proba(feature_df)[0]
        fraud_prob = float(probs[self._fraud_class_idx])
        predict_latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)

        if not math.isfinite(fraud_prob) or fraud_prob < 0.0 or fraud_prob > 1.0:
            raise ModelAdapterError("INVALID_MODEL_OUTPUT", "Classifier returned non-finite or out-of-range probability.")

        raw_risk_score = round(fraud_prob * 100.0, 4)
        integer_risk_score = int(round(fraud_prob * 100.0))

        explanation_status, explanation_payload = self.explain(
            normalized_features,
            feature_df,
            fraud_prob,
        )

        return {
            "success": True,
            "riskScore": integer_risk_score,
            "rawRiskScore": raw_risk_score,
            "fraudProbability": round(fraud_prob, 6),
            "modelName": self._model_name,
            "modelVersion": self.model_version,
            "featureSchemaVersion": FEATURE_SCHEMA_VERSION,
            "evaluationSource": "ML",
            "explanationStatus": explanation_status,
            "explanations": explanation_payload,
            "evaluationMetadata": {
                "adapterId": self._model_id,
                "inferenceLatencyMs": predict_latency_ms,
                "scoreScale": "0-100_PROBABILITY_X_100",
                "calibratedProbability": False,
                "featureOrdering": list(FEATURE_ORDER),
                "trainingDatasetNote": "Synthetic training distribution (SANDBOX only)",
            },
            "calibratedProbability": False,
        }

    def explain(
        self,
        normalized_features: dict[str, Any],
        feature_df: pd.DataFrame,
        fraud_probability: float,
    ) -> tuple[str, dict[str, Any] | None]:
        if not self._enable_shap or self._explainer is None:
            return ("UNAVAILABLE", None)

        try:
            t0 = time.perf_counter()
            preprocessor = self._pipeline.named_steps["preprocessor"]
            transformed = preprocessor.transform(feature_df)
            transformed_names = list(preprocessor.get_feature_names_out())

            raw_shap = self._explainer.shap_values(transformed)
            if isinstance(raw_shap, np.ndarray) and raw_shap.ndim == 3:
                if self._fraud_class_idx >= raw_shap.shape[2]:
                    logger.warning("SHAP fraud class index out of range; preserving valid prediction.")
                    return ("FAILED", None)
                shap_vec = raw_shap[0, :, self._fraud_class_idx]
            elif isinstance(raw_shap, list):
                if self._fraud_class_idx >= len(raw_shap):
                    logger.warning("SHAP class list index out of range; preserving valid prediction.")
                    return ("FAILED", None)
                shap_vec = np.asarray(raw_shap[self._fraud_class_idx])[0]
            else:
                arr = np.asarray(raw_shap)
                if arr.ndim != 2 or arr.shape[0] < 1:
                    logger.warning("Incompatible SHAP array dimensions; preserving valid prediction.")
                    return ("FAILED", None)
                shap_vec = arr[0]

            shap_vec = np.asarray(shap_vec, dtype=float).reshape(-1)
            if len(transformed_names) != len(shap_vec):
                logger.warning(
                    "SHAP dimension mismatch (%d names vs %d contributions); preserving valid prediction.",
                    len(transformed_names),
                    len(shap_vec),
                )
                return ("FAILED", None)

            expected_val = self._explainer.expected_value
            if hasattr(expected_val, "__len__"):
                if self._fraud_class_idx >= len(expected_val):
                    logger.warning("SHAP expected_value index out of range; preserving valid prediction.")
                    return ("FAILED", None)
                base_val = float(expected_val[self._fraud_class_idx])
            else:
                base_val = float(expected_val)

            if not math.isfinite(base_val) or not (0.0 <= base_val <= 1.0):
                logger.warning("Non-finite or out-of-range SHAP base value; preserving valid prediction.")
                return ("FAILED", None)

            grouped_contribs: dict[str, float] = {feat: 0.0 for feat in FEATURE_ORDER}
            for col_name, val in zip(transformed_names, shap_vec):
                contrib = float(val)
                if not math.isfinite(contrib):
                    logger.warning("Non-finite SHAP contribution for '%s'; preserving valid prediction.", col_name)
                    return ("FAILED", None)
                if col_name.startswith("num__"):
                    src = col_name[len("num__"):]
                    if src not in grouped_contribs:
                        logger.warning("Unmapped SHAP numeric feature '%s'; preserving valid prediction.", col_name)
                        return ("FAILED", None)
                    grouped_contribs[src] += contrib
                elif col_name.startswith("cat__transactionType_"):
                    grouped_contribs["transactionType"] += contrib
                elif col_name.startswith("cat__deviceType_"):
                    grouped_contribs["deviceType"] += contrib
                else:
                    logger.warning("Unmapped SHAP transformed feature '%s'; preserving valid prediction.", col_name)
                    return ("FAILED", None)

            total_shap = sum(grouped_contribs.values())
            reconstructed_prob = base_val + total_shap
            reconstruction_err = abs(fraud_probability - reconstructed_prob)
            if (
                not math.isfinite(reconstructed_prob)
                or not math.isfinite(reconstruction_err)
                or reconstruction_err > SHAP_RECONSTRUCTION_TOLERANCE
            ):
                logger.warning(
                    "SHAP reconstruction error %.6g exceeded tolerance %.6g; preserving valid prediction.",
                    reconstruction_err,
                    SHAP_RECONSTRUCTION_TOLERANCE,
                )
                return ("FAILED", None)

            explain_latency_ms = round((time.perf_counter() - t0) * 1000.0, 3)

            items = []
            for feat in FEATURE_ORDER:
                contrib = grouped_contribs[feat]
                direction = (
                    "INCREASES_RISK"
                    if contrib > 1e-6
                    else ("DECREASES_RISK" if contrib < -1e-6 else "NEUTRAL")
                )
                items.append(
                    {
                        "feature": feat,
                        "value": normalized_features[feat],
                        "contribution": round(contrib, 6),
                        "scorePointsContribution": round(contrib * 100.0, 2),
                        "direction": direction,
                    }
                )

            items.sort(key=lambda item: abs(item["contribution"]), reverse=True)

            return (
                "AVAILABLE",
                {
                    "method": "TREESHAP",
                    "outputScale": "PROBABILITY_CONTRIBUTION_RELATIVE_TO_BASELINE",
                    "baseValue": round(base_val, 6),
                    "reconstructedProbability": round(reconstructed_prob, 6),
                    "reconstructionError": round(reconstruction_err, 8),
                    "latencyMs": explain_latency_ms,
                    "topContributors": items,
                },
            )
        except Exception as exc:  # pragma: no cover - defensive failure isolation
            logger.warning("SHAP explanation failed (%s); preserving valid prediction.", type(exc).__name__)
            return ("FAILED", None)

    def get_metadata(self) -> dict[str, Any]:
        return {
            "ready": self.is_ready(),
            "adapterId": self._model_id,
            "modelName": self._model_name,
            "modelVersion": self.model_version,
            "modelType": self._meta.get("modelType") if self._meta else None,
            "featureSchemaVersion": FEATURE_SCHEMA_VERSION,
            "features": list(FEATURE_ORDER),
            "numericFeatures": list(NUMERIC_FEATURES),
            "categoricalFeatures": list(CATEGORICAL_FEATURES),
            "featureContract": FEATURE_CONTRACT_SPEC,
            "supportedCategories": {
                "transactionType": list(SUPPORTED_TRANSACTION_TYPES),
                "deviceType": list(SUPPORTED_DEVICE_TYPES),
            },
            "integrityVerified": self._integrity_verified,
            "featureSchemaCompatible": self._compatible,
            "modelArtifactSha256": self._actual_model_sha256,
            "metaArtifactSha256": self._actual_meta_sha256,
            "explanationAvailable": self._explainer is not None,
            "calibratedProbability": False,
            "environment": "SANDBOX",
            "statusReason": None if self.is_ready() else self._load_error,
        }
