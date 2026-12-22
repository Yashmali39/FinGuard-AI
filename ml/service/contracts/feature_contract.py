"""Versioned feature engineering contract for Banking Random Forest v1."""

from __future__ import annotations

import math
from typing import Any, Literal

FEATURE_SCHEMA_VERSION = "banking_features_v1.0"

FEATURE_ORDER = (
    "amount",
    "transactionType",
    "hour",
    "velocityLastHour",
    "amountSumLastHour",
    "isNewBeneficiary",
    "deviceType",
    "isForeignIp",
    "locationMismatch",
)

NUMERIC_FEATURES = (
    "amount",
    "hour",
    "velocityLastHour",
    "amountSumLastHour",
    "isNewBeneficiary",
    "isForeignIp",
    "locationMismatch",
)

CATEGORICAL_FEATURES = (
    "transactionType",
    "deviceType",
)

SUPPORTED_TRANSACTION_TYPES = ("CARD", "IMPS", "NEFT", "RTGS", "UPI")
SUPPORTED_DEVICE_TYPES = ("ATM", "Mobile", "POS", "Web")

FEATURE_CONTRACT_SPEC: dict[str, dict[str, Any]] = {
    "amount": {
        "type": "float",
        "required": True,
        "constraints": {"gt": 0, "le": 1_000_000_000, "currency": "INR"},
        "missingBehavior": "REJECT_INVALID",
        "source": "validated_bank_transaction",
    },
    "transactionType": {
        "type": "string",
        "required": True,
        "supportedValues": list(SUPPORTED_TRANSACTION_TYPES),
        "caseSensitive": True,
        "missingBehavior": "REJECT_UNSUPPORTED_CATEGORY",
        "source": "validated_bank_transaction",
    },
    "hour": {
        "type": "int",
        "required": True,
        "constraints": {"ge": 0, "le": 23, "timezone": "Asia/Kolkata"},
        "missingBehavior": "REJECT_INVALID",
        "source": "server_derived_occurred_at",
    },
    "velocityLastHour": {
        "type": "int",
        "required": True,
        "constraints": {"ge": 0, "le": 1_000_000},
        "missingBehavior": "REJECT_INVALID",
        "source": "server_derived_transaction_history",
    },
    "amountSumLastHour": {
        "type": "float",
        "required": True,
        "constraints": {"ge": 0, "le": 1_000_000_000_000},
        "missingBehavior": "REJECT_INVALID",
        "source": "server_derived_transaction_history",
    },
    "isNewBeneficiary": {
        "type": "int",
        "required": True,
        "supportedValues": [0, 1],
        "missingBehavior": "REJECT_INVALID",
        "source": "server_derived_beneficiary_history",
    },
    "deviceType": {
        "type": "string",
        "required": True,
        "supportedValues": list(SUPPORTED_DEVICE_TYPES),
        "caseSensitive": True,
        "missingBehavior": "CONSERVATIVE_DEGRADED_OR_REJECT",
        "source": "bank_provided_context",
        "compatibilityNote": "Trained model recognizes ATM, Mobile, POS, Web only; external API values such as Desktop or Tablet must be handled via conservative degradation rather than remapping.",
    },
    "isForeignIp": {
        "type": "int",
        "required": True,
        "supportedValues": [0, 1],
        "missingBehavior": "CONSERVATIVE_DEGRADED_OR_REJECT",
        "source": "bank_provided_context",
    },
    "locationMismatch": {
        "type": "int",
        "required": True,
        "supportedValues": [0, 1],
        "missingBehavior": "CONSERVATIVE_DEGRADED_OR_REJECT",
        "source": "bank_provided_context",
    },
}


class FeatureContractError(ValueError):
    """Raised when incoming features violate the versioned model contract."""

    def __init__(self, code: str, message: str, field: str | None = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.field = field


def _require_finite_number(value: Any, field: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise FeatureContractError(
            "INVALID_FEATURE_TYPE",
            f"Feature '{field}' must be a finite number.",
            field=field,
        )
    num = float(value)
    if not math.isfinite(num):
        raise FeatureContractError(
            "NON_FINITE_FEATURE",
            f"Feature '{field}' must be finite.",
            field=field,
        )
    return num


def _require_int_in_range(value: Any, field: str, min_val: int, max_val: int) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise FeatureContractError(
            "INVALID_FEATURE_TYPE",
            f"Feature '{field}' must be an integer.",
            field=field,
        )
    if isinstance(value, float) and (not math.isfinite(value) or not value.is_integer()):
        raise FeatureContractError(
            "INVALID_FEATURE_TYPE",
            f"Feature '{field}' must be an exact integer.",
            field=field,
        )
    parsed = int(value)
    if parsed < min_val or parsed > max_val:
        raise FeatureContractError(
            "FEATURE_OUT_OF_RANGE",
            f"Feature '{field}' must be between {min_val} and {max_val}.",
            field=field,
        )
    return parsed


def validate_and_normalize_features(raw: dict[str, Any]) -> dict[str, Any]:
    """
    Validates raw prediction payload against banking_features_v1.0.
    Strictly preserves missing-vs-zero semantics and case-sensitive trained categories.
    """
    missing_fields = [f for f in FEATURE_ORDER if f not in raw or raw[f] is None]
    if missing_fields:
        raise FeatureContractError(
            "MISSING_REQUIRED_FEATURE",
            f"Missing required model feature(s): {', '.join(missing_fields)}.",
            field=missing_fields[0],
        )

    amount = _require_finite_number(raw["amount"], "amount")
    if amount <= 0 or amount > 1_000_000_000:
        raise FeatureContractError(
            "FEATURE_OUT_OF_RANGE",
            "Feature 'amount' must be > 0 and <= 1000000000.",
            field="amount",
        )

    tx_type = raw["transactionType"]
    if not isinstance(tx_type, str) or tx_type not in SUPPORTED_TRANSACTION_TYPES:
        raise FeatureContractError(
            "MODEL_FEATURE_UNSUPPORTED_CATEGORY",
            f"transactionType '{tx_type}' is not supported by {FEATURE_SCHEMA_VERSION}.",
            field="transactionType",
        )

    device_type = raw["deviceType"]
    if not isinstance(device_type, str) or device_type not in SUPPORTED_DEVICE_TYPES:
        raise FeatureContractError(
            "MODEL_FEATURE_UNSUPPORTED_CATEGORY",
            f"deviceType '{device_type}' is not supported by trained model vocabulary ({', '.join(SUPPORTED_DEVICE_TYPES)}).",
            field="deviceType",
        )

    hour = _require_int_in_range(raw["hour"], "hour", 0, 23)
    velocity = _require_int_in_range(raw["velocityLastHour"], "velocityLastHour", 0, 1_000_000)

    amount_sum = _require_finite_number(raw["amountSumLastHour"], "amountSumLastHour")
    if amount_sum < 0 or amount_sum > 1_000_000_000_000:
        raise FeatureContractError(
            "FEATURE_OUT_OF_RANGE",
            "Feature 'amountSumLastHour' must be >= 0.",
            field="amountSumLastHour",
        )

    is_new = _require_int_in_range(raw["isNewBeneficiary"], "isNewBeneficiary", 0, 1)
    is_foreign = _require_int_in_range(raw["isForeignIp"], "isForeignIp", 0, 1)
    loc_mismatch = _require_int_in_range(raw["locationMismatch"], "locationMismatch", 0, 1)

    return {
        "amount": amount,
        "transactionType": tx_type,
        "hour": hour,
        "velocityLastHour": velocity,
        "amountSumLastHour": amount_sum,
        "isNewBeneficiary": is_new,
        "deviceType": device_type,
        "isForeignIp": is_foreign,
        "locationMismatch": loc_mismatch,
    }
