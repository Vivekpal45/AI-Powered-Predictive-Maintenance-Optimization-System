from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from backend.app.core.security import get_current_user
from backend.app.db.database import get_db
from backend.app.models.db_models import Machine, Prediction, SensorReading, User
from backend.app.services.rag_service import rag_service

router = APIRouter(prefix="/api", tags=["RAG & AI Diagnosis"])


class RAGAskRequest(BaseModel):
    question: str = Field(..., min_length=3, example="Why is torque high and what maintenance steps are needed?")
    machine_code: Optional[str] = Field(default="M001", example="M001")


@router.get("/machines/{machine_code}/ai-diagnosis")
def get_machine_ai_diagnosis(
    machine_code: str,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")

    latest_reading = (
        db.query(SensorReading)
        .filter(SensorReading.machine_id == machine.id)
        .order_by(SensorReading.id.desc())
        .first()
    )
    latest_pred = (
        db.query(Prediction)
        .filter(Prediction.machine_id == machine.id)
        .order_by(Prediction.id.desc())
        .first()
    )

    if not latest_reading or not latest_pred:
        raise HTTPException(
            status_code=400,
            detail="No sensor readings found for this machine. Ingest or simulate a reading first.",
        )

    reading_dict = {
        "air_temp_c": latest_reading.air_temp_c,
        "process_temp_c": latest_reading.process_temp_c,
        "temp_diff_c": latest_reading.temp_diff_c,
        "rpm": latest_reading.rpm,
        "torque": latest_reading.torque,
        "tool_wear": latest_reading.tool_wear,
        "power_w": latest_reading.power_w,
    }
    pred_dict = {
        "is_anomaly": latest_pred.is_anomaly,
        "anomaly_score": latest_pred.anomaly_score,
        "failure_probability": latest_pred.failure_probability,
        "risk_level": latest_pred.risk_level,
        "health_score": latest_pred.health_score,
        "condition": latest_pred.condition,
    }

    return rag_service.generate_diagnosis(
        machine_code=machine.machine_code,
        machine_name=machine.name,
        reading=reading_dict,
        prediction=pred_dict,
    )


@router.post("/rag/ask")
def ask_maintenance_assistant(
    payload: RAGAskRequest,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    if payload.machine_code:
        machine = db.query(Machine).filter(Machine.machine_code == payload.machine_code).first()
        if not machine:
            raise HTTPException(status_code=404, detail="Machine not found")

        latest_reading = (
            db.query(SensorReading)
            .filter(SensorReading.machine_id == machine.id)
            .order_by(SensorReading.id.desc())
            .first()
        )
        latest_pred = (
            db.query(Prediction)
            .filter(Prediction.machine_id == machine.id)
            .order_by(Prediction.id.desc())
            .first()
        )

        if latest_reading and latest_pred:
            reading_dict = {
                "air_temp_c": latest_reading.air_temp_c,
                "process_temp_c": latest_reading.process_temp_c,
                "temp_diff_c": latest_reading.temp_diff_c,
                "rpm": latest_reading.rpm,
                "torque": latest_reading.torque,
                "tool_wear": latest_reading.tool_wear,
                "power_w": latest_reading.power_w,
            }
            pred_dict = {
                "is_anomaly": latest_pred.is_anomaly,
                "anomaly_score": latest_pred.anomaly_score,
                "failure_probability": latest_pred.failure_probability,
                "risk_level": latest_pred.risk_level,
                "health_score": latest_pred.health_score,
                "condition": latest_pred.condition,
            }
            return rag_service.generate_diagnosis(
                machine_code=machine.machine_code,
                machine_name=machine.name,
                reading=reading_dict,
                prediction=pred_dict,
                user_question=payload.question,
            )

    docs = rag_service.retrieve(payload.question, top_k=3)
    return {
        "question": payload.question,
        "cited_sops": docs,
    }


@router.post("/rag/reload")
def reload_knowledge_base(_: User = Depends(get_current_user)):
    count = rag_service.reload_knowledge_base()
    return {"message": "Knowledge base reloaded successfully", "indexed_sections": count}