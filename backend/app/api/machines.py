from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from backend.app.core.security import get_current_user, require_roles
from backend.app.db.database import get_db
from backend.app.models.db_models import Machine, User
from backend.app.schemas.schemas import MachineCreate, MachineResponse, MachineUpdate

router = APIRouter(prefix="/api/machines", tags=["Machines"])


@router.post("/", response_model=MachineResponse, status_code=status.HTTP_201_CREATED)
def create_machine(
    payload: MachineCreate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin", "engineer")),
):
    existing = db.query(Machine).filter(Machine.machine_code == payload.machine_code).first()
    if existing:
        raise HTTPException(status_code=400, detail="Machine code already exists")

    machine = Machine(**payload.model_dump())
    db.add(machine)
    db.commit()
    db.refresh(machine)
    return machine


@router.get("/", response_model=List[MachineResponse])
def list_machines(
    status_filter: Optional[str] = None,
    search: Optional[str] = None,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    query = db.query(Machine)
    if status_filter:
        query = query.filter(Machine.status == status_filter)
    if search:
        query = query.filter(
            (Machine.name.ilike(f"%{search}%")) | (Machine.machine_code.ilike(f"%{search}%"))
        )
    return query.order_by(Machine.id.desc()).all()


@router.get("/{machine_code}", response_model=MachineResponse)
def get_machine(
    machine_code: str,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")
    return machine


@router.put("/{machine_code}", response_model=MachineResponse)
def update_machine(
    machine_code: str,
    payload: MachineUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin", "engineer")),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")

    for key, value in payload.model_dump(exclude_unset=True).items():
        setattr(machine, key, value)

    db.commit()
    db.refresh(machine)
    return machine


@router.delete("/{machine_code}")
def deactivate_machine(
    machine_code: str,
    db: Session = Depends(get_db),
    _: User = Depends(require_roles("admin")),
):
    machine = db.query(Machine).filter(Machine.machine_code == machine_code).first()
    if not machine:
        raise HTTPException(status_code=404, detail="Machine not found")

    machine.status = "Inactive"
    db.commit()
    return {"message": f"Machine {machine_code} deactivated successfully"}