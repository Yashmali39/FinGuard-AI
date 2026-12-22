"""Pydantic I/O schemas for the FastAPI ML inference service."""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field


class PredictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=False)

    amount: float = Field(..., description="Transaction amount in INR (> 0)")
    transactionType: str = Field(..., description="Payment rail: CARD, IMPS, NEFT, RTGS, or UPI")
    hour: int = Field(..., description="Server-derived transaction hour (0-23)")
    velocityLastHour: int = Field(..., description="Server-derived 60m velocity count")
    amountSumLastHour: float = Field(..., description="Server-derived 60m cumulative INR sum")
    isNewBeneficiary: int = Field(..., description="1 if first-time beneficiary, else 0")
    deviceType: str = Field(..., description="Trained category: ATM, Mobile, POS, or Web")
    isForeignIp: int = Field(..., description="1 if foreign/anonymizing IP, else 0")
    locationMismatch: int = Field(..., description="1 if location mismatch, else 0")


class FeatureAttributionItem(BaseModel):
    feature: str
    value: Any
    contribution: float
    scorePointsContribution: float
    direction: Literal["INCREASES_RISK", "DECREASES_RISK", "NEUTRAL"]


class ExplanationPayload(BaseModel):
    method: str
    outputScale: str
    baseValue: float
    reconstructedProbability: float
    reconstructionError: float
    latencyMs: float
    topContributors: list[FeatureAttributionItem]


class PredictResponse(BaseModel):
    success: bool = True
    riskScore: int = Field(..., ge=0, le=100)
    rawRiskScore: float = Field(..., ge=0.0, le=100.0)
    fraudProbability: float = Field(..., ge=0.0, le=1.0)
    modelName: str
    modelVersion: str
    featureSchemaVersion: str
    evaluationSource: Literal["ML"] = "ML"
    explanationStatus: Literal["AVAILABLE", "UNAVAILABLE", "FAILED"]
    explanations: ExplanationPayload | None = None
    evaluationMetadata: dict[str, Any]
    calibratedProbability: bool = False
