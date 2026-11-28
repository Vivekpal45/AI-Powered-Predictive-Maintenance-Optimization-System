from pathlib import Path
import joblib
import numpy as np
import pandas as pd

ARTIFACT_PATH = Path(__file__).resolve().parents[3] / "ml" / "ml_artifacts.joblib"
artifacts = joblib.load(ARTIFACT_PATH)

scaler = artifacts["scaler"]
anomaly_model = artifacts["anomaly_model"]
failure_model = artifacts["failure_model"]
FEATURE_COLS = artifacts["feature_cols"]
SCORE_MIN = artifacts["score_min"]
SCORE_MAX = artifacts["score_max"]

TYPE_MAP = {"L": 0, "M": 1, "H": 2}

def run_ml_inference(
    machine_type: str,
    air_temp_c: float,
    process_temp_c: float,
    rpm: float,
    torque: float,
    tool_wear: float,
) -> dict:
    temp_diff_c = round(process_temp_c - air_temp_c, 2)
    power_w = round(torque * (rpm * 2 * np.pi / 60), 2)
    machine_type_encoded = TYPE_MAP.get(machine_type.upper(), 1)

    features = {
        "machine_type_encoded": machine_type_encoded,
        "air_temp_c": air_temp_c,
        "process_temp_c": process_temp_c,
        "temp_diff_c": temp_diff_c,
        "rpm": rpm,
        "torque": torque,
        "tool_wear": tool_wear,
        "power_w": power_w,
    }

    sample_df = pd.DataFrame([features])[FEATURE_COLS]
    scaled = scaler.transform(sample_df)

    # Anomaly detection
    is_anomaly = bool(anomaly_model.predict(scaled)[0] == -1)
    raw_anom = float(-anomaly_model.decision_function(scaled)[0])
    anomaly_score = round(
        float(np.clip((raw_anom - SCORE_MIN) / (SCORE_MAX - SCORE_MIN), 0.0, 1.0)), 2
    )

    # Failure risk
    failure_prob = round(float(failure_model.predict_proba(scaled)[0][1]), 2)
    if failure_prob >= 0.7:
        risk_level = "HIGH"
    elif failure_prob >= 0.35:
        risk_level = "MEDIUM"
    else:
        risk_level = "LOW"

    # 0-100 Health Score
    penalty = (0.65 * failure_prob) + (0.35 * anomaly_score)
    health_score = int(np.clip(round(100 * (1 - penalty)), 0, 100))

    if health_score >= 90:
        condition = "Excellent"
    elif health_score >= 75:
        condition = "Good"
    elif health_score >= 50:
        condition = "Warning"
    elif health_score >= 25:
        condition = "Poor"
    else:
        condition = "Critical"

    return {
        "computed_features": {"temp_diff_c": temp_diff_c, "power_w": power_w},
        "is_anomaly": is_anomaly,
        "anomaly_score": anomaly_score,
        "failure_probability": failure_prob,
        "risk_level": risk_level,
        "health_score": health_score,
        "condition": condition,
    }