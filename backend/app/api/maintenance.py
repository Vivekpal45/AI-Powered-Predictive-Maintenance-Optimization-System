from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from backend.app.api.sensors import restore_machine_after_maintenance
from backend.app.core.security import get_current_user, require_roles
from backend.app.db.database import get_db
from backend.app.models.db_models import Machine, MaintenanceRecord, User
from backend.app.schemas.schemas import MaintenanceCreate, MaintenanceResponse

router = APIRouter(prefix="/api", tags=["Maintenance Records"])


@router.post(
    "/machines/{machine_code}/maintenance",
    response_model=MaintenanceResponse,
    status_code=status.HTTP_201_CREATED,
)
def log_maintenance(
    machine_code: str,
    payload: MaintenanceCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("admin", "engineer")),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")

    record = MaintenanceRecord(
        machine_id=machine.id,
        technician_name=current_user.name,
        maintenance_type=payload.maintenance_type,
        description=payload.description,
        status=payload.status,
    )
    db.add(record)
    db.commit()
    db.refresh(record)

    # Closed-loop recovery: restore machine only after maintenance is marked Completed
    if (payload.status or "").strip().lower() == "completed":
        restore_machine_after_maintenance(machine, db)

    return record


@router.get("/machines/{machine_code}/maintenance", response_model=List[MaintenanceResponse])
def get_machine_maintenance(
    machine_code: str,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")

    return (
        db.query(MaintenanceRecord)
        .filter(MaintenanceRecord.machine_id == machine.id)
        .order_by(MaintenanceRecord.id.desc())
        .all()
    )


@router.get("/maintenance", response_model=List[MaintenanceResponse])
def get_all_maintenance(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return db.query(MaintenanceRecord).order_by(MaintenanceRecord.id.desc()).all()