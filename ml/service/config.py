"""Configuration and trusted artifact manifest for FinGuard ML Inference Service."""

import ipaddress
import os
from dataclasses import dataclass
from pathlib import Path

BASE_ML_DIR = Path(__file__).resolve().parent.parent
MODELS_DIR = BASE_ML_DIR / "models"

# Trusted baseline SHA-256 checksums matching Phase 1/2 protected artifacts (v0.3.0-phase2).
# Never derived dynamically from the file being verified.
TRUSTED_ARTIFACT_MANIFEST = {
    "banking_rf_v1": {
        "model_name": "banking_fraud_rf",
        "model_path": MODELS_DIR / "banking_fraud_pipeline.joblib",
        "meta_path": MODELS_DIR / "banking_feature_meta.json",
        "expected_model_sha256": "c409b7380a05f1601c78256d62f8ad40c229ba95240930053cb3cd1e519c957f",
        "expected_meta_sha256": "15ef45f3681ec8fd1c9fa45f1e8a5440657d01d3001e72c0b1421bef425a7153",
    }
}


def is_loopback_host(host: str) -> bool:
    normalized = (host or "").strip().lower()
    if normalized == "localhost":
        return True
    try:
        return ipaddress.ip_address(normalized).is_loopback
    except ValueError:
        return False


@dataclass(frozen=True)
class MLServiceSettings:
    host: str
    port: int
    active_model_id: str
    internal_token: str | None
    expected_model_sha256: str | None
    expected_meta_sha256: str | None
    max_concurrent_inference: int
    semaphore_timeout_sec: float
    max_request_bytes: int
    enable_shap: bool
    model_path_override: Path | None = None
    meta_path_override: Path | None = None

    @classmethod
    def from_env(cls) -> "MLServiceSettings":
        host = os.environ.get("ML_HOST", "127.0.0.1").strip() or "127.0.0.1"
        port = int(os.environ.get("ML_PORT", "5001"))
        active_model_id = os.environ.get("ML_ACTIVE_MODEL", "banking_rf_v1").strip()
        internal_token = os.environ.get("ML_INTERNAL_TOKEN") or None
        if internal_token:
            internal_token = internal_token.strip() or None

        manifest = TRUSTED_ARTIFACT_MANIFEST.get(active_model_id, {})
        expected_model_sha256 = (
            os.environ.get("ML_EXPECTED_MODEL_SHA256", "").strip().lower()
            or manifest.get("expected_model_sha256")
        )
        expected_meta_sha256 = (
            os.environ.get("ML_EXPECTED_META_SHA256", "").strip().lower()
            or manifest.get("expected_meta_sha256")
        )

        max_concurrent = max(1, int(os.environ.get("ML_MAX_CONCURRENT_INFERENCE", "16")))
        sem_timeout = max(0.05, float(os.environ.get("ML_SEMAPHORE_TIMEOUT_SEC", "1.5")))
        max_bytes = max(1024, int(os.environ.get("ML_MAX_REQUEST_BYTES", "32768")))
        enable_shap = os.environ.get("ML_ENABLE_SHAP", "true").strip().lower() != "false"

        return cls(
            host=host,
            port=port,
            active_model_id=active_model_id,
            internal_token=internal_token,
            expected_model_sha256=expected_model_sha256,
            expected_meta_sha256=expected_meta_sha256,
            max_concurrent_inference=max_concurrent,
            semaphore_timeout_sec=sem_timeout,
            max_request_bytes=max_bytes,
            enable_shap=enable_shap,
        )
