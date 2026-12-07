"""
FinGuard AI — Python ML Inference & Fraud Scoring Microservice
Lightweight, resilient HTTP service providing real-time banking fraud prediction,
feature importance attribution, and decision policy evaluation.
"""

import sys
import os
import json
import logging
from http.server import HTTPServer, BaseHTTPRequestHandler
import pandas as pd
import joblib


logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

# Resolve model path
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL_PATH = os.path.join(BASE_DIR, "models", "banking_fraud_pipeline.joblib")
META_PATH = os.path.join(BASE_DIR, "models", "banking_feature_meta.json")

pipeline = None
meta = None

try:
    logging.info(f"Loading pipeline from {MODEL_PATH}...")
    pipeline = joblib.load(MODEL_PATH)
    with open(META_PATH, "r") as f:
        meta = json.load(f)
    logging.info(f"Pipeline and metadata successfully loaded. Version: {meta.get('version')}")
except Exception as e:
    logging.error(f"Error loading ML model pipeline: {e}")

FEATURE_NAMES = [
    "amount", "transactionType", "hour", "velocityLastHour",
    "amountSumLastHour", "isNewBeneficiary", "deviceType",
    "isForeignIp", "locationMismatch"
]

def evaluate_fraud_indicators(features):
    """
    Computes explainability indicators highlighting why a transaction
    received its specific risk score.
    """
    indicators = []
    amount = float(features.get("amount", 0))
    velocity = int(features.get("velocityLastHour", 0))
    hour = int(features.get("hour", 12))
    is_new = int(features.get("isNewBeneficiary", 0))
    is_foreign = int(features.get("isForeignIp", 0))
    loc_mismatch = int(features.get("locationMismatch", 0))
    
    if velocity >= 5:
        indicators.append(f"Extreme velocity spike: {velocity} transactions in past 60 min")
    elif velocity >= 3:
        indicators.append(f"Elevated velocity: {velocity} transactions in past 60 min")
        
    if amount >= 250000:
        indicators.append(f"Unusually large transaction value: ₹{amount:,.2f}")
    elif amount >= 100000 and is_new == 1:
        indicators.append(f"High-value payment to newly added beneficiary: ₹{amount:,.2f}")
        
    if 1 <= hour <= 5 and amount > 25000:
        indicators.append(f"High-risk odd-hours transaction at {hour}:00 AM")
        
    if is_foreign == 1:
        indicators.append("Transaction initiated from foreign IP or known proxy network")
        
    if loc_mismatch == 1:
        indicators.append("Geographic location mismatch between user registration and transaction origin")
        
    return indicators

def score_transaction(payload):
    """
    Extracts features, runs inference through scikit-learn pipeline,
    evaluates critical rules, and maps to APPROVE / STEP_UP / DECLINE.
    """
    if pipeline is None:
        raise RuntimeError("ML Pipeline is not loaded")
        
    amount = float(payload.get("amount", 0))
    tx_type = str(payload.get("transactionType", "UPI")).upper()
    hour = int(payload.get("hour", 12))
    velocity = int(payload.get("velocityLastHour", 0))
    amount_sum = float(payload.get("amountSumLastHour", 0))
    is_new = int(payload.get("isNewBeneficiary", 0))
    device = str(payload.get("deviceType", "Mobile")).capitalize()
    is_foreign = int(payload.get("isForeignIp", 0))
    loc_mismatch = int(payload.get("locationMismatch", 0))
    
    # Construct exact dataframe expected by preprocessor
    row = pd.DataFrame([{
        "amount": amount,
        "transactionType": tx_type,
        "hour": hour,
        "velocityLastHour": velocity,
        "amountSumLastHour": amount_sum,
        "isNewBeneficiary": is_new,
        "deviceType": device,
        "isForeignIp": is_foreign,
        "locationMismatch": loc_mismatch
    }])[FEATURE_NAMES]
    
    # Model probability
    probs = pipeline.predict_proba(row)[0]
    prob_fraud = float(probs[1])
    base_risk_score = int(round(prob_fraud * 100))
    
    # Evaluate indicators
    indicators = evaluate_fraud_indicators({
        "amount": amount,
        "velocityLastHour": velocity,
        "hour": hour,
        "isNewBeneficiary": is_new,
        "isForeignIp": is_foreign,
        "locationMismatch": loc_mismatch
    })
    
    # Critical Fraud Rules Override
    critical_rule = False
    risk_score = base_risk_score
    
    # Rule 1: High velocity storm (>= 5 transactions in hour)
    if velocity >= 5:
        critical_rule = True
        risk_score = max(risk_score, 88)
        
    # Rule 2: Foreign IP with large transfer to new beneficiary
    if is_foreign == 1 and is_new == 1 and amount > 50000:
        critical_rule = True
        risk_score = max(risk_score, 85)
        
    # Rule 3: Single massive transaction (> 500,000 INR)
    if amount > 500000:
        critical_rule = True
        risk_score = max(risk_score, 92)
        
    # Determine Decision & Prediction category
    if risk_score >= 71 or critical_rule:
        decision = "DECLINE"
        prediction = "FRAUD"
    elif risk_score >= 31:
        decision = "STEP_UP"
        prediction = "SUSPICIOUS"
    else:
        decision = "APPROVE"
        prediction = "SAFE"
        
    explanation = "; ".join(indicators) if indicators else "Transaction behavior conforms to legitimate historical patterns."
    
    return {
        "success": True,
        "riskScore": int(risk_score),
        "probability": round(prob_fraud, 4),
        "prediction": prediction,
        "decision": decision,
        "modelVersion": meta.get("version", "banking_fraud_v1.0") if meta else "banking_fraud_v1.0",
        "confidence": round(float(max(probs[0], probs[1])), 4),
        "indicators": indicators,
        "explanation": explanation,
        "criticalRuleTriggered": critical_rule
    }

class MLInferenceHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Override to keep logs clean
        logging.info("%s - - [%s] %s" % (self.client_address[0], self.log_date_time_string(), format % args))

    def do_GET(self):
        if self.path == "/health" or self.path == "/":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            resp = {
                "status": "healthy" if pipeline is not None else "degraded",
                "service": "FinGuard ML Inference Service",
                "modelVersion": meta.get("version", "unknown") if meta else "unknown",
                "features": FEATURE_NAMES
            }
            self.wfile.write(json.dumps(resp).encode("utf-8"))
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if self.path == "/predict":
            try:
                content_len = int(self.headers.get("Content-Length", 0))
                body = self.rfile.read(content_len)
                payload = json.loads(body.decode("utf-8"))
                
                result = score_transaction(payload)
                
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps(result).encode("utf-8"))
            except Exception as e:
                logging.error(f"Inference error: {e}")
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"success": False, "error": str(e)}).encode("utf-8"))
        else:
            self.send_response(404)
            self.end_headers()

def run_server(port=5001):
    server = HTTPServer(("127.0.0.1", port), MLInferenceHandler)
    logging.info(f"FinGuard ML Inference Server listening on http://127.0.0.1:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    server.server_close()
    logging.info("Server stopped.")

if __name__ == "__main__":
    port = int(os.environ.get("ML_PORT", 5001))
    run_server(port=port)
