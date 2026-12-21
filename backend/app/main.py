import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from backend.app.api import auth, machines, maintenance, rag, sensors
from backend.app.core.config import settings
from backend.app.core.security import hash_password
from backend.app.db.database import Base, SessionLocal, engine
from backend.app.models import db_models  # noqa: F401
from backend.app.models.db_models import User
from backend.app.services.ml_service import run_ml_inference

Base.metadata.create_all(bind=engine)


def seed_default_admin() -> None:
    """Ensure a default admin account exists on fresh cloud databases."""
    admin_email = os.getenv("DEFAULT_ADMIN_EMAIL", "teamc@factory.com").strip().lower()
    admin_password = os.getenv("DEFAULT_ADMIN_PASSWORD", "Admin@123")
    admin_name = os.getenv("DEFAULT_ADMIN_NAME", "Team C Admin").strip()

    db = SessionLocal()
    try:
        existing = db.query(User).filter(User.email == admin_email).first()
        if not existing:
            db.add(
                User(
                    name=admin_name,
                    email=admin_email,
                    hashed_password=hash_password(admin_password),
                    role="admin",
                )
            )
            db.commit()
    except IntegrityError:
        db.rollback()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


seed_default_admin()

app = FastAPI(title=settings.PROJECT_NAME)

cors_origins_env = os.getenv("CORS_ORIGINS", "").strip()
if cors_origins_env and cors_origins_env != "*":
    allow_origins = [
        origin.strip().rstrip("/")
        for origin in cors_origins_env.split(",")
        if origin.strip()
    ]
    allow_credentials = True
else:
    allow_origins = ["*"]
    allow_credentials = False

app.add_middleware(
    CORSMiddleware,
    allow_origins=allow_origins,
    allow_credentials=allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(machines.router)
app.include_router(sensors.router)
app.include_router(maintenance.router)
app.include_router(rag.router)


class SensorTestInput(BaseModel):
    machine_type: str = Field(default="L", pattern="^(L|M|H|l|m|h)$")
    air_temp_c: float = Field(..., example=35.5)
    process_temp_c: float = Field(..., example=44.0)
    rpm: float = Field(..., gt=0, example=1320)
    torque: float = Field(..., ge=0, example=64.5)
    tool_wear: float = Field(..., ge=0, example=215)


@app.get("/")
def health_check():
    return {"status": "running", "project": settings.PROJECT_NAME}


@app.post("/api/ml/test-predict")
def test_ml_prediction(payload: SensorTestInput):
    return run_ml_inference(
        machine_type=payload.machine_type,
        air_temp_c=payload.air_temp_c,
        process_temp_c=payload.process_temp_c,
        rpm=payload.rpm,
        torque=payload.torque,
        tool_wear=payload.tool_wear,
    )