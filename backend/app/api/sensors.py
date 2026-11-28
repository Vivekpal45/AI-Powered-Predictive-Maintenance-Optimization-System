from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from backend.app.core.security import get_current_user
from backend.app.db.database import get_db
from backend.app.models.db_models import Machine, Prediction, SensorReading, User
from backend.app.schemas.schemas import (
    PredictionResponse,
    SensorIngestResponse,
    SensorReadingCreate,
    SensorReadingResponse,
)
from backend.app.services.ml_service import run_ml_inference

router = APIRouter(prefix="/api", tags=["Sensors & Predictions"])


def _process_reading(machine: Machine, payload: SensorReadingCreate, db: Session) -> dict:
    ml_result = run_ml_inference(
        machine_type=machine.machine_type,
        air_temp_c=payload.air_temp_c,
        process_temp_c=payload.process_temp_c,
        rpm=payload.rpm,
        torque=payload.torque,
        tool_wear=payload.tool_wear,
    )

    reading = SensorReading(
        machine_id=machine.id,
        air_temp_c=payload.air_temp_c,
        process_temp_c=payload.process_temp_c,
        temp_diff_c=ml_result["computed_features"]["temp_diff_c"],
        rpm=payload.rpm,
        torque=payload.torque,
        tool_wear=payload.tool_wear,
        power_w=ml_result["computed_features"]["power_w"],
    )
    db.add(reading)
    db.commit()
    db.refresh(reading)

    prediction = Prediction(
        machine_id=machine.id,
        reading_id=reading.id,
        is_anomaly=ml_result["is_anomaly"],
        anomaly_score=ml_result["anomaly_score"],
        failure_probability=ml_result["failure_probability"],
        risk_level=ml_result["risk_level"],
        health_score=ml_result["health_score"],
        condition=ml_result["condition"],
    )
    db.add(prediction)
    db.commit()
    db.refresh(prediction)

    return {
        "machine_code": machine.machine_code,
        "reading": reading,
        "prediction": prediction,
    }


@router.post(
    "/machines/{machine_code}/sensor-readings",
    response_model=SensorIngestResponse,
    status_code=status.HTTP_201_CREATED,
)
def ingest_sensor_reading(
    machine_code: str,
    payload: SensorReadingCreate,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")
    if machine.status != "Active":
        raise HTTPException(status_code=400, detail="Cannot ingest data for an Inactive machine")

    return _process_reading(machine, payload, db)


@router.post("/machines/{machine_code}/simulate", response_model=SensorIngestResponse)
def simulate_sensor_reading(
    machine_code: str,
    mode: str = "faulty",  # "normal" or "faulty"
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")

    if mode == "normal":
        sample = SensorReadingCreate(
            air_temp_c=25.2, process_temp_c=35.8, rpm=1510, torque=38.5, tool_wear=45
        )
    else:
        sample = SensorReadingCreate(
            air_temp_c=35.5, process_temp_c=44.0, rpm=1320, torque=64.5, tool_wear=215
        )

    return _process_reading(machine, sample, db)


@router.get("/machines/{machine_code}/sensor-readings", response_model=List[SensorReadingResponse])
def get_sensor_history(
    machine_code: str,
    limit: int = 50,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")

    return (
        db.query(SensorReading)
        .filter(SensorReading.machine_id == machine.id)
        .order_by(SensorReading.id.desc())
        .limit(limit)
        .all()
    )


@router.get("/machines/{machine_code}/predictions", response_model=List[PredictionResponse])
def get_prediction_history(
    machine_code: str,
    limit: int = 50,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")

    return (
        db.query(Prediction)
        .filter(Prediction.machine_id == machine.id)
        .order_by(Prediction.id.desc())
        .limit(limit)
        .all()
    )


@router.get("/dashboard/summary")
def get_dashboard_summary(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    machines = db.query(Machine).all()
    total_machines = len(machines)
    healthy = 0
    warning = 0
    critical = 0
    active_anomalies = 0

    for m in machines:
        latest_pred = (
            db.query(Prediction)
            .filter(Prediction.machine_id == m.id)
            .order_by(Prediction.id.desc())
            .first()
        )
        if not latest_pred:
            healthy += 1
            continue
        if latest_pred.is_anomaly:
            active_anomalies += 1
        if latest_pred.health_score >= 75:
            healthy += 1
        elif latest_pred.health_score >= 50:
            warning += 1
        else:
            critical += 1

    return {
        "total_machines": total_machines,
        "healthy_machines": healthy,
        "warning_machines": warning,
        "critical_machines": critical,
        "active_anomalies": active_anomalies,
    }