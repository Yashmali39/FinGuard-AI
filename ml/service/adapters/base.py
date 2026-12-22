"""Abstract base model adapter defining a stable inference & explainability interface."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any
import pandas as pd


class ModelAdapterError(RuntimeError):
    """Base error for model loading, integrity, compatibility, or inference failures."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class ModelIntegrityError(ModelAdapterError):
    """Raised when artifact checksum verification fails before deserialization."""


class ModelCompatibilityError(ModelAdapterError):
    """Raised when loaded model metadata or pipeline structure violates expected contracts."""


class BaseModelAdapter(ABC):
    """Contract that all future replaceable FinGuard ML models must satisfy."""

    @abstractmethod
    def load(self) -> None:
        """Verify artifacts and load model state once during service startup."""

    @abstractmethod
    def is_ready(self) -> bool:
        """Return True iff artifacts passed integrity checks and model is loaded & compatible."""

    @abstractmethod
    def validate_features(self, raw_payload: dict[str, Any]) -> tuple[dict[str, Any], pd.DataFrame]:
        """Validate incoming payload against versioned feature schema and return model DataFrame."""

    @abstractmethod
    def predict(
        self,
        normalized_features: dict[str, Any],
        feature_df: pd.DataFrame,
    ) -> dict[str, Any]:
        """Execute pure model risk scoring and genuine local explanations (without business policy decisions)."""

    @abstractmethod
    def explain(
        self,
        normalized_features: dict[str, Any],
        feature_df: pd.DataFrame,
        fraud_probability: float,
    ) -> tuple[str, dict[str, Any] | None]:
        """Compute genuine model feature attributions or return explicit UNAVAILABLE/FAILED status."""

    @abstractmethod
    def get_metadata(self) -> dict[str, Any]:
        """Return sanitized model identity, version, schema version, and capabilities without paths."""
