"""
FinGuard AI — Banking Domain Fraud Detection Model Training
This script trains a dedicated banking transaction fraud detection model using
realistic payment patterns (UPI, IMPS, NEFT, RTGS, CARD, velocity, hour, geo-mismatch).
It serializes the full scikit-learn Pipeline (preprocessing + model) and metadata.
"""

import os
import json
import numpy as np
import pandas as pd
import joblib
from sklearn.pipeline import Pipeline
from sklearn.compose import ColumnTransformer
from sklearn.preprocessing import StandardScaler, OneHotEncoder
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import classification_report, roc_auc_score

def generate_synthetic_banking_data(n_samples=25000, random_state=42):
    """
    Generates a realistic synthetic banking fraud dataset simulating
    Indian digital transactions, velocity surges, and common fraud vectors.
    """
    np.random.seed(random_state)
    
    # 1. Transaction Types
    tx_types = ["UPI", "IMPS", "NEFT", "RTGS", "CARD"]
    tx_probs = [0.50, 0.25, 0.12, 0.05, 0.08]
    transaction_types = np.random.choice(tx_types, size=n_samples, p=tx_probs)
    
    # 2. Hours (peak 9 AM - 9 PM, quiet 1 AM - 5 AM)
    raw_hour_probs = np.array([
        0.015, 0.01, 0.005, 0.005, 0.01, 0.02, 0.03, 0.04, 0.06, 0.07, 0.07, 0.06,
        0.06, 0.06, 0.06, 0.07, 0.07, 0.08, 0.08, 0.06, 0.04, 0.03, 0.02, 0.015
    ])
    hour_probs = raw_hour_probs / raw_hour_probs.sum()
    hours = np.random.choice(range(24), size=n_samples, p=hour_probs)
    
    # 3. Base Amount in INR (log-normal distribution)
    base_amounts = np.exp(np.random.normal(loc=7.5, scale=1.4, size=n_samples))
    base_amounts = np.clip(np.round(base_amounts, 2), 10.0, 500000.0)
    
    # 4. Device types
    devices = ["Mobile", "Web", "POS", "ATM"]
    device_probs = [0.65, 0.20, 0.10, 0.05]
    device_types = np.random.choice(devices, size=n_samples, p=device_probs)
    
    # 5. History / Context features
    velocity_last_hour = np.random.poisson(lam=0.4, size=n_samples)
    amount_sum_last_hour = velocity_last_hour * base_amounts * np.random.uniform(0.5, 1.2, size=n_samples)
    is_new_beneficiary = np.random.choice([0, 1], size=n_samples, p=[0.75, 0.25])
    is_foreign_ip = np.random.choice([0, 1], size=n_samples, p=[0.96, 0.04])
    location_mismatch = np.random.choice([0, 1], size=n_samples, p=[0.92, 0.08])
    
    # 6. Synthesize Fraud Labels using risk score heuristics + noise
    fraud_score = np.zeros(n_samples)
    
    # High velocity surge
    fraud_score += (velocity_last_hour >= 4) * 35.0
    fraud_score += (velocity_last_hour >= 2) * 15.0
    
    # High value to new beneficiary
    fraud_score += ((base_amounts > 100000) & (is_new_beneficiary == 1)) * 40.0
    
    # Odd hours (1 AM - 5 AM) with high amount
    fraud_score += ((hours >= 1) & (hours <= 5) & (base_amounts > 50000)) * 25.0
    
    # Foreign IP / VPN / proxy
    fraud_score += (is_foreign_ip == 1) * 30.0
    
    # Geographic location mismatch
    fraud_score += (location_mismatch == 1) * 20.0
    
    # Extreme amount (> 300,000)
    fraud_score += (base_amounts > 300000) * 20.0
    
    # Add random realistic noise
    fraud_score += np.random.normal(loc=0, scale=12, size=n_samples)
    
    # Fraud condition (target ~ 3-5% positive fraud rate)
    is_fraud = (fraud_score >= 42.0).astype(int)
    
    df = pd.DataFrame({
        "amount": base_amounts,
        "transactionType": transaction_types,
        "hour": hours,
        "velocityLastHour": velocity_last_hour,
        "amountSumLastHour": amount_sum_last_hour,
        "isNewBeneficiary": is_new_beneficiary,
        "deviceType": device_types,
        "isForeignIp": is_foreign_ip,
        "locationMismatch": location_mismatch,
        "isFraud": is_fraud,
    })
    
    return df

def train_and_export():
    print("Generating banking transaction training data...")
    df = generate_synthetic_banking_data(n_samples=30000)
    
    fraud_rate = df["isFraud"].mean() * 100
    print(f"Total samples: {len(df)}, Fraud rate: {fraud_rate:.2f}%")
    
    features = [
        "amount", "transactionType", "hour", "velocityLastHour",
        "amountSumLastHour", "isNewBeneficiary", "deviceType",
        "isForeignIp", "locationMismatch"
    ]
    target = "isFraud"
    
    X = df[features]
    y = df[target]
    
    # Split train/test
    from sklearn.model_selection import train_test_split
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.2, random_state=42, stratify=y
    )
    
    numeric_features = ["amount", "hour", "velocityLastHour", "amountSumLastHour", "isNewBeneficiary", "isForeignIp", "locationMismatch"]
    categorical_features = ["transactionType", "deviceType"]
    
    preprocessor = ColumnTransformer(
        transformers=[
            ("num", StandardScaler(), numeric_features),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), categorical_features),
        ],
        remainder="drop"
    )
    
    # Random Forest Classifier (balanced weights)
    model = RandomForestClassifier(
        n_estimators=100,
        max_depth=8,
        min_samples_split=10,
        class_weight="balanced",
        random_state=42,
        n_jobs=-1
    )
    
    pipeline = Pipeline(steps=[
        ("preprocessor", preprocessor),
        ("classifier", model)
    ])
    
    print("Fitting model pipeline...")
    pipeline.fit(X_train, y_train)
    
    # Evaluate
    y_pred = pipeline.predict(X_test)
    y_prob = pipeline.predict_proba(X_test)[:, 1]
    
    auc = roc_auc_score(y_test, y_prob)
    print("\nModel Evaluation on Test Split:")
    print(f"ROC-AUC: {auc:.4f}")
    print(classification_report(y_test, y_pred, target_names=["Legitimate", "Fraud"]))
    
    # Ensure export directory exists
    export_dir = "ml/models"
    os.makedirs(export_dir, exist_ok=True)
    
    pipeline_path = os.path.join(export_dir, "banking_fraud_pipeline.joblib")
    joblib.dump(pipeline, pipeline_path)
    print(f"Model pipeline successfully saved to: {pipeline_path}")
    
    # Metadata
    meta = {
        "version": "banking_fraud_v1.0",
        "modelType": "RandomForestClassifier",
        "target": "isFraud",
        "numericFeatures": numeric_features,
        "categoricalFeatures": categorical_features,
        "allFeatures": features,
        "thresholds": {
            "lowRiskMax": 30,
            "intermediateRiskMax": 70,
            "highRiskMin": 71,
        },
        "decisions": {
            "low": "APPROVE",
            "medium": "STEP_UP",
            "high": "DECLINE",
        },
        "trainedSamples": len(df),
        "testRocAuc": round(float(auc), 4),
    }
    
    meta_path = os.path.join(export_dir, "banking_feature_meta.json")
    with open(meta_path, "w") as f:
        json.dump(meta, f, indent=4)
    print(f"Feature metadata saved to: {meta_path}")

if __name__ == "__main__":
    train_and_export()
