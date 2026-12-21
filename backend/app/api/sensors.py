import random
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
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

# Lifecycle thresholds for gradual wear -> warning -> critical -> breakdown shutdown
SHUTDOWN_WEAR_LIMIT = 235
MAX_CRITICAL_STREAK = 5
STATUS_RANK = {
    "Active": 0,
    "Warning": 1,
    "Critical": 2,
    "Shutdown": 3,
    "Inactive": 3,
}


def _update_machine_status(
    machine: Machine,
    reading: SensorReading,
    prediction: Prediction,
    db: Session,
) -> None:
    """Escalate machine lifecycle status monotonically until maintenance resets it."""
    if reading.tool_wear >= SHUTDOWN_WEAR_LIMIT:
        new_status = "Shutdown"
    else:
        recent_preds = (
            db.query(Prediction)
            .filter(Prediction.machine_id == machine.id)
            .order_by(Prediction.id.desc())
            .limit(MAX_CRITICAL_STREAK)
            .all()
        )
        if len(recent_preds) >= MAX_CRITICAL_STREAK and all(
            p.health_score < 50 for p in recent_preds
        ):
            new_status = "Shutdown"
        elif prediction.health_score < 50 or (prediction.risk_level or "").upper() in (
            "HIGH",
            "CRITICAL",
        ):
            new_status = "Critical"
        elif (
            prediction.health_score < 75
            or prediction.is_anomaly
            or (prediction.risk_level or "").upper() == "MEDIUM"
        ):
            new_status = "Warning"
        else:
            new_status = "Active"

    current_rank = STATUS_RANK.get(machine.status, 0)
    next_rank = STATUS_RANK.get(new_status, 0)
    if next_rank > current_rank:
        machine.status = new_status
        db.commit()
        db.refresh(machine)


def _process_reading(
    machine: Machine,
    payload: SensorReadingCreate,
    db: Session,
    update_status: bool = True,
) -> dict:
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

    if update_status:
        _update_machine_status(machine, reading, prediction, db)

    return {
        "machine_code": machine.machine_code,
        "reading": reading,
        "prediction": prediction,
    }


def _generate_healthy_baseline() -> SensorReadingCreate:
    air_temp = round(random.uniform(24.2, 25.8), 1)
    process_temp = round(air_temp + random.uniform(10.6, 11.4), 1)
    return SensorReadingCreate(
        air_temp_c=air_temp,
        process_temp_c=process_temp,
        rpm=random.randint(1510, 1575),
        torque=round(random.uniform(34.0, 39.5), 1),
        tool_wear=random.randint(4, 12),
    )


def _generate_next_lifecycle_sample(
    last_reading: Optional[SensorReading] = None,
) -> SensorReadingCreate:
    """Progress sensor telemetry smoothly from Healthy -> Warning -> Critical -> Breakdown."""
    if not last_reading:
        return _generate_healthy_baseline()

    next_wear = min(260, int(last_reading.tool_wear) + random.randint(8, 12))

    if next_wear <= 140:
        t = next_wear / 140.0
        base_air = 24.5 + (29.2 - 24.5) * t
        base_dt = 11.1 + (9.7 - 11.1) * t
        base_rpm = 1550 + (1440 - 1550) * t
        base_torque = 35.5 + (48.0 - 35.5) * t
    elif next_wear <= 185:
        t = (next_wear - 140) / 45.0
        base_air = 29.2 + (32.8 - 29.2) * t
        base_dt = 9.7 + (8.7 - 9.7) * t
        base_rpm = 1440 + (1365 - 1440) * t
        base_torque = 48.0 + (57.0 - 48.0) * t
    else:
        t = min(1.35, (next_wear - 185) / 25.0)
        base_air = 32.8 + (36.5 - 32.8) * t
        base_dt = 8.7 + (7.6 - 8.7) * t
        base_rpm = 1365 + (1275 - 1365) * t
        base_torque = 57.0 + (68.0 - 57.0) * t

    air_temp = round(min(38.5, max(23.5, base_air + random.uniform(-0.35, 0.35))), 1)
    temp_diff = min(11.8, max(7.0, base_dt + random.uniform(-0.18, 0.18)))
    process_temp = round(air_temp + temp_diff, 1)
    rpm = int(min(1650, max(1220, round(base_rpm + random.randint(-12, 12)))))
    torque = round(min(72.5, max(32.0, base_torque + random.uniform(-1.0, 1.0))), 1)

    return SensorReadingCreate(
        air_temp_c=air_temp,
        process_temp_c=process_temp,
        rpm=rpm,
        torque=torque,
        tool_wear=next_wear,
    )


def restore_machine_after_maintenance(machine: Machine, db: Session) -> dict:
    """Called by maintenance API when a repair log is marked Completed."""
    machine.status = "Active"
    db.commit()
    db.refresh(machine)

    fresh_sample = _generate_healthy_baseline()
    return _process_reading(machine, fresh_sample, db, update_status=False)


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
    if machine.status in ("Inactive", "Shutdown"):
        raise HTTPException(
            status_code=400,
            detail=f"Machine is {machine.status}. Log a Completed maintenance record to restart.",
        )

    return _process_reading(machine, payload, db)


@router.post("/machines/{machine_code}/simulate", response_model=SensorIngestResponse)
def simulate_sensor_reading(
    machine_code: str,
    mode: str = "auto",  # "auto", "normal", "warning", or "faulty"
    steps: int = Query(1, ge=1, le=20),
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")

    if machine.status in ("Inactive", "Shutdown"):
        raise HTTPException(
            status_code=400,
            detail="Machine is Shut Down after breakdown. Log a Completed maintenance record to repair and restart.",
        )

    normalized_mode = mode.strip().lower()

    if normalized_mode == "auto":
        result = None
        for _ in range(steps):
            if machine.status in ("Inactive", "Shutdown"):
                break
            last_reading = (
                db.query(SensorReading)
                .filter(SensorReading.machine_id == machine.id)
                .order_by(SensorReading.id.desc())
                .first()
            )
            sample = _generate_next_lifecycle_sample(last_reading)
            result = _process_reading(machine, sample, db)
        return result

    if normalized_mode == "normal":
        if machine.status != "Active":
            raise HTTPException(
                status_code=400,
                detail=f"Machine is in {machine.status} state. Log a Completed maintenance action to restore healthy operation.",
            )
        sample = _generate_healthy_baseline()
        return _process_reading(machine, sample, db)

    if normalized_mode == "warning":
        air_temp = round(random.uniform(29.8, 31.8), 1)
        process_temp = round(air_temp + random.uniform(8.8, 9.5), 1)
        sample = SensorReadingCreate(
            air_temp_c=air_temp,
            process_temp_c=process_temp,
            rpm=random.randint(1370, 1425),
            torque=round(random.uniform(50.0, 55.5), 1),
            tool_wear=random.randint(148, 172),
        )
        return _process_reading(machine, sample, db)

    if normalized_mode == "faulty":
        air_temp = round(random.uniform(34.2, 36.8), 1)
        process_temp = round(air_temp + random.uniform(7.5, 8.3), 1)
        sample = SensorReadingCreate(
            air_temp_c=air_temp,
            process_temp_c=process_temp,
            rpm=random.randint(1275, 1340),
            torque=round(random.uniform(61.5, 68.5), 1),
            tool_wear=random.randint(200, 206),
        )
        return _process_reading(machine, sample, db)

    raise HTTPException(
        status_code=400,
        detail="Invalid simulation mode. Use: auto, normal, warning, or faulty.",
    )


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
        if latest_pred and latest_pred.is_anomaly:
            active_anomalies += 1

        if m.status in ("Critical", "Shutdown"):
            critical += 1
        elif m.status == "Warning":
            warning += 1
        elif not latest_pred or latest_pred.health_score >= 75:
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