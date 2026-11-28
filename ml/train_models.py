import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.metrics import (
    classification_report,
    confusion_matrix,
    roc_auc_score,
)
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

# 1. Load cleaned dataset
df = pd.read_csv("data/cleaned_ai4i2020.csv")

FEATURE_COLS = [
    "machine_type_encoded",
    "air_temp_c",
    "process_temp_c",
    "temp_diff_c",
    "rpm",
    "torque",
    "tool_wear",
    "power_w",
]

X = df[FEATURE_COLS]
y = df["machine_failure"]

# 2. Train-Test Split (80% train, 20% test)
X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.2, random_state=42, stratify=y
)

# 3. Feature Scaling
scaler = StandardScaler()
X_train_scaled = scaler.fit_transform(X_train)
X_test_scaled = scaler.transform(X_test)

# 4. Train Anomaly Detection Model (Isolation Forest on normal rows)
X_train_normal = X_train_scaled[y_train == 0]
anomaly_model = IsolationForest(
    n_estimators=100, contamination=0.04, random_state=42
)
anomaly_model.fit(X_train_normal)

# Calibration bounds to normalize anomaly score into 0.0 - 1.0
raw_train_scores = -anomaly_model.decision_function(X_train_scaled)
score_min = float(np.percentile(raw_train_scores, 1))
score_max = float(np.percentile(raw_train_scores, 99))

# 5. Train Failure-Risk Prediction Model (Random Forest)
failure_model = RandomForestClassifier(
    n_estimators=150, class_weight="balanced", random_state=42
)
failure_model.fit(X_train_scaled, y_train)

# 6. Evaluate Failure-Risk Model
y_pred = failure_model.predict(X_test_scaled)
y_prob = failure_model.predict_proba(X_test_scaled)[:, 1]

print("=== FAILURE PREDICTION EVALUATION ===")
print(classification_report(y_test, y_pred, digits=4))
print("ROC-AUC Score:", round(roc_auc_score(y_test, y_prob), 4))
print("Confusion Matrix:\n", confusion_matrix(y_test, y_pred))

# 7. Save all trained artifacts into one bundle
artifacts = {
    "scaler": scaler,
    "anomaly_model": anomaly_model,
    "failure_model": failure_model,
    "feature_cols": FEATURE_COLS,
    "score_min": score_min,
    "score_max": score_max,
}
joblib.dump(artifacts, "ml/ml_artifacts.joblib")
print("\nSaved trained models successfully to: ml/ml_artifacts.joblib")


# 8. Quick Sanity Check on a High-Risk Sample
def evaluate_machine(sample_dict):
    sample_df = pd.DataFrame([sample_dict])[FEATURE_COLS]
    scaled = scaler.transform(sample_df)

    # Anomaly detection
    is_anomaly = bool(anomaly_model.predict(scaled)[0] == -1)
    raw_anom = float(-anomaly_model.decision_function(scaled)[0])
    anomaly_score = round(
        float(np.clip((raw_anom - score_min) / (score_max - score_min), 0.0, 1.0)), 2
    )

    # Failure risk
    failure_prob = round(float(failure_model.predict_proba(scaled)[0][1]), 2)
    if failure_prob >= 0.7:
        risk_level = "HIGH"
    elif failure_prob >= 0.35:
        risk_level = "MEDIUM"
    else:
        risk_level = "LOW"

    # 0-100 Health Score (weighted combination of failure risk & anomaly score)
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
        "is_anomaly": is_anomaly,
        "anomaly_score": anomaly_score,
        "failure_probability": failure_prob,
        "risk_level": risk_level,
        "health_score": health_score,
        "condition": condition,
    }


sample_faulty = {
    "machine_type_encoded": 0,
    "air_temp_c": 35.5,
    "process_temp_c": 44.0,
    "temp_diff_c": 8.5,
    "rpm": 1320,
    "torque": 64.5,
    "tool_wear": 215,
    "power_w": 8915.84,
}
print("\n=== SAMPLE FAULTY MACHINE OUTPUT ===")
print(evaluate_machine(sample_faulty))