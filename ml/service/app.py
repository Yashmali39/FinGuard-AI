"""
FinGuard AI — FastAPI Python ML Inference Microservice (Phase 3).

Internal microservice providing model loading with artifact integrity verification,
versioned feature contract validation, bounded concurrency inference, and genuine
TreeSHAP attributions without enforcing banking risk policies or auth decisions.
"""

from __future__ import annotations

import asyncio
import hmac
import json
import logging
from contextlib import asynccontextmanager
from typing import Any

import anyio
import uvicorn
from fastapi import FastAPI, Header, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from ml.service.adapters.base import BaseModelAdapter, ModelAdapterError
from ml.service.adapters.rf_adapter import BankingRandomForestAdapter
from ml.service.config import (
    MLServiceSettings,
    TRUSTED_ARTIFACT_MANIFEST,
    is_loopback_host,
)
from ml.service.contracts.feature_contract import (
    FEATURE_ORDER,
    FEATURE_SCHEMA_VERSION,
    FeatureContractError,
)
from ml.service.contracts.schemas import PredictRequest, PredictResponse

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("finguard.ml.service")


def _build_default_adapter(settings: MLServiceSettings) -> BaseModelAdapter:
    manifest = TRUSTED_ARTIFACT_MANIFEST.get(settings.active_model_id)
    if manifest is None:
        raise ModelAdapterError(
            "UNKNOWN_ACTIVE_MODEL",
            f"Configured ML_ACTIVE_MODEL '{settings.active_model_id}' is not registered in the trusted manifest.",
        )

    return BankingRandomForestAdapter(
        model_id=settings.active_model_id,
        model_name=manifest["model_name"],
        model_path=settings.model_path_override or manifest["model_path"],
        meta_path=settings.meta_path_override or manifest["meta_path"],
        expected_model_sha256=settings.expected_model_sha256,
        expected_meta_sha256=settings.expected_meta_sha256,
        enable_shap=settings.enable_shap,
    )


def create_app(
    *,
    settings: MLServiceSettings | None = None,
    adapter: BaseModelAdapter | None = None,
) -> FastAPI:
    resolved_settings = settings or MLServiceSettings.from_env()

    if not is_loopback_host(resolved_settings.host) and not resolved_settings.internal_token:
        raise RuntimeError(
            "Refusing unauthenticated non-loopback ML service binding: ML_INTERNAL_TOKEN is required when ML_HOST is non-loopback."
        )

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        application.state.settings = resolved_settings
        application.state.inference_semaphore = asyncio.Semaphore(
            resolved_settings.max_concurrent_inference
        )
        application.state.startup_error = None
        application.state.adapter = None

        try:
            active_adapter = adapter or _build_default_adapter(resolved_settings)
            active_adapter.load()
            application.state.adapter = active_adapter
        except Exception as exc:
            sanitized_msg = (
                exc.message
                if isinstance(exc, ModelAdapterError)
                else "ML model adapter failed startup initialization."
            )
            application.state.startup_error = sanitized_msg
            application.state.adapter = adapter if adapter is not None else None
            logger.error("ML adapter startup failure: %s", sanitized_msg)

        yield

    application = FastAPI(
        title="FinGuard AI Internal ML Inference Service",
        version="3.0.0",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )

    @application.exception_handler(RequestValidationError)
    async def validation_exception_handler(_req: Request, _exc: RequestValidationError):
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            content={
                "success": False,
                "errorCode": "INVALID_FEATURE_CONTRACT",
                "message": "Request payload violates the versioned ML feature schema.",
            },
        )

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(_req: Request, exc: Exception):
        logger.error("Unhandled ML inference error: %s", type(exc).__name__)
        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "errorCode": "ML_INTERNAL_ERROR",
                "message": "Internal ML inference error.",
            },
        )

    def _verify_internal_trust(x_ml_internal_token: str | None) -> JSONResponse | None:
        expected = application.state.settings.internal_token
        if not expected:
            return None
        if not x_ml_internal_token or not hmac.compare_digest(x_ml_internal_token, expected):
            return JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={
                    "success": False,
                    "errorCode": "ML_INTERNAL_UNAUTHORIZED",
                    "message": "Missing or invalid internal ML service token.",
                },
            )
        return None

    @application.get("/")
    @application.get("/health")
    async def get_health():
        active: BaseModelAdapter | None = application.state.adapter
        ready = bool(active is not None and active.is_ready())
        meta = active.get_metadata() if active is not None else {}
        payload = {
            "status": "healthy" if ready else "degraded",
            "ready": ready,
            "service": "FinGuard ML Inference Service",
            "modelName": meta.get("modelName", "unknown"),
            "modelVersion": meta.get("modelVersion", "unknown"),
            "featureSchemaVersion": meta.get("featureSchemaVersion", FEATURE_SCHEMA_VERSION),
            "featureSchemaCompatible": bool(meta.get("featureSchemaCompatible", False)),
            "integrityVerified": bool(meta.get("integrityVerified", False)),
            "explanationAvailable": bool(meta.get("explanationAvailable", False)),
            "features": meta.get("features", list(FEATURE_ORDER)),
        }
        return JSONResponse(
            status_code=status.HTTP_200_OK if ready else status.HTTP_503_SERVICE_UNAVAILABLE,
            content=payload,
        )

    @application.get("/health/live")
    async def get_liveness():
        return {
            "status": "alive",
            "service": "FinGuard ML Inference Service",
        }

    @application.get("/health/ready")
    async def get_readiness():
        active: BaseModelAdapter | None = application.state.adapter
        if active is None or not active.is_ready():
            reason = (
                (active.get_metadata().get("statusReason") if active is not None else None)
                or application.state.startup_error
                or "Model adapter is not loaded or failed verification."
            )
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "ready": False,
                    "status": "not_ready",
                    "errorCode": "MODEL_NOT_READY",
                    "message": reason,
                },
            )

        meta = active.get_metadata()
        return {
            "ready": True,
            "status": "ready",
            "modelName": meta.get("modelName"),
            "modelVersion": meta.get("modelVersion"),
            "featureSchemaVersion": meta.get("featureSchemaVersion"),
            "integrityVerified": meta.get("integrityVerified"),
            "explanationAvailable": meta.get("explanationAvailable"),
        }

    @application.get("/model/info")
    async def get_model_info(
        x_ml_internal_token: str | None = Header(default=None, alias="X-ML-Internal-Token"),
    ):
        auth_error = _verify_internal_trust(x_ml_internal_token)
        if auth_error is not None:
            return auth_error

        active: BaseModelAdapter | None = application.state.adapter
        if active is None:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "success": False,
                    "errorCode": "MODEL_NOT_READY",
                    "message": application.state.startup_error or "Model metadata is unavailable.",
                },
            )
        return active.get_metadata()

    @application.post("/predict", response_model=PredictResponse)
    async def predict_risk(
        request: Request,
        x_ml_internal_token: str | None = Header(default=None, alias="X-ML-Internal-Token"),
    ):
        auth_error = _verify_internal_trust(x_ml_internal_token)
        if auth_error is not None:
            return auth_error

        max_bytes = application.state.settings.max_request_bytes
        content_len = request.headers.get("content-length")
        if content_len is not None:
            try:
                if int(content_len) > max_bytes:
                    return JSONResponse(
                        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                        content={
                            "success": False,
                            "errorCode": "PAYLOAD_TOO_LARGE",
                            "message": "ML inference request payload exceeds allowed size.",
                        },
                    )
            except ValueError:
                pass

        raw_bytes = await request.body()
        if len(raw_bytes) > max_bytes:
            return JSONResponse(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                content={
                    "success": False,
                    "errorCode": "PAYLOAD_TOO_LARGE",
                    "message": "ML inference request payload exceeds allowed size.",
                },
            )

        try:
            raw_json: Any = json.loads(raw_bytes.decode("utf-8"))
        except Exception:
            return JSONResponse(
                status_code=status.HTTP_400_BAD_REQUEST,
                content={
                    "success": False,
                    "errorCode": "MALFORMED_JSON",
                    "message": "Request body must be valid UTF-8 JSON.",
                },
            )

        if not isinstance(raw_json, dict):
            return JSONResponse(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                content={
                    "success": False,
                    "errorCode": "INVALID_FEATURE_CONTRACT",
                    "message": "Request payload must be a JSON object.",
                },
            )

        # Validate structure strictly with Pydantic (forbids extra keys) BEFORE model contract checks
        try:
            PredictRequest.model_validate(raw_json)
        except ValidationError:
            # Let contract validation identify missing/category issues if keys match, else return 422
            extra_keys = set(raw_json.keys()) - set(FEATURE_ORDER)
            if extra_keys:
                return JSONResponse(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    content={
                        "success": False,
                        "errorCode": "UNKNOWN_FEATURE_FIELDS",
                        "message": "Request contains unsupported feature fields.",
                    },
                )

        active: BaseModelAdapter | None = application.state.adapter
        if active is None or not active.is_ready():
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "success": False,
                    "errorCode": "MODEL_NOT_READY",
                    "message": application.state.startup_error or "ML inference service is not ready.",
                },
            )

        try:
            normalized_features, feature_df = active.validate_features(raw_json)
        except FeatureContractError as contract_err:
            return JSONResponse(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                content={
                    "success": False,
                    "errorCode": contract_err.code,
                    "field": contract_err.field,
                    "message": contract_err.message,
                },
            )

        semaphore: asyncio.Semaphore = application.state.inference_semaphore
        try:
            await asyncio.wait_for(
                semaphore.acquire(),
                timeout=application.state.settings.semaphore_timeout_sec,
            )
        except asyncio.TimeoutError:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "success": False,
                    "errorCode": "ML_INFERENCE_BUSY",
                    "message": "ML inference concurrency capacity reached; retry shortly.",
                },
            )

        try:
            result = await anyio.to_thread.run_sync(
                active.predict,
                normalized_features,
                feature_df,
            )
            return result
        except ModelAdapterError as adapter_err:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "success": False,
                    "errorCode": adapter_err.code,
                    "message": adapter_err.message,
                },
            )
        finally:
            semaphore.release()

    return application


app = create_app()


def run_server() -> None:
    settings = MLServiceSettings.from_env()
    logger.info(
        "Starting FinGuard FastAPI ML Inference Server on http://%s:%s (activeModel=%s)",
        settings.host,
        settings.port,
        settings.active_model_id,
    )
    uvicorn.run(
        app,
        host=settings.host,
        port=settings.port,
        log_level="info",
        access_log=True,
    )


if __name__ == "__main__":
    run_server()
