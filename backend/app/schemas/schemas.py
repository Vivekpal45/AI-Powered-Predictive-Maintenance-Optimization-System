from datetime import datetime
from typing import Optional
from pydantic import BaseModel, Field


# --- Auth Schemas ---
class UserCreate(BaseModel):
    name: str = Field(..., min_length=2, example="TeamC")
    email: str = Field(..., example="teamc@factory.com")
    password: str = Field(..., min_length=6, example="Admin@123")
    role: str = Field(default="admin", pattern="^(admin|engineer|operator)$")


class UserLogin(BaseModel):
    email: str = Field(..., example="teamc@factory.com")
    password: str = Field(..., example="Admin@123")


class UserResponse(BaseModel):
    id: int
    name: str
    email: str
    role: str
    created_at: datetime

    class Config:
        from_attributes = True


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserResponse


# --- Machine Schemas ---
class MachineCreate(BaseModel):
    machine_code: str = Field(..., example="M001")
    name: str = Field(..., example="Industrial Motor 01")
    machine_type: str = Field(default="M", pattern="^(L|M|H)$")
    location: str = Field(..., example="Production Unit A")
    status: str = Field(default="Active", pattern="^(Active|Inactive)$")


class MachineUpdate(BaseModel):
    name: Optional[str] = None
    machine_type: Optional[str] = Field(default=None, pattern="^(L|M|H)$")
    location: Optional[str] = None
    status: Optional[str] = Field(default=None, pattern="^(Active|Inactive)$")


class MachineResponse(BaseModel):
    id: int
    machine_code: str
    name: str
    machine_type: str
    location: str
    status: str
    created_at: datetime

    class Config:
        from_attributes = True


# --- Sensor & Prediction Schemas ---
class SensorReadingCreate(BaseModel):
    air_temp_c: float = Field(..., ge=-20, le=100, example=35.5)
    process_temp_c: float = Field(..., ge=-20, le=150, example=44.0)
    rpm: float = Field(..., gt=0, le=10000, example=1320)
    torque: float = Field(..., ge=0, le=500, example=64.5)
    tool_wear: float = Field(..., ge=0, le=1000, example=215)


class SensorReadingResponse(BaseModel):
    id: int
    machine_id: int
    air_temp_c: float
    process_temp_c: float
    temp_diff_c: float
    rpm: float
    torque: float
    tool_wear: float
    power_w: float
    recorded_at: datetime

    class Config:
        from_attributes = True


class PredictionResponse(BaseModel):
    id: int
    machine_id: int
    reading_id: int
    is_anomaly: bool
    anomaly_score: float
    failure_probability: float
    risk_level: str
    health_score: int
    condition: str
    created_at: datetime

    class Config:
        from_attributes = True


class SensorIngestResponse(BaseModel):
    machine_code: str
    reading: SensorReadingResponse
    prediction: PredictionResponse


# --- Maintenance Record Schemas ---
class MaintenanceCreate(BaseModel):
    maintenance_type: str = Field(..., pattern="^(Preventive|Corrective)$", example="Corrective")
    description: str = Field(..., min_length=5, example="Inspected bearing assembly and replaced worn tool.")
    status: str = Field(default="Completed", pattern="^(Completed|Scheduled|In Progress)$")


class MaintenanceResponse(BaseModel):
    id: int
    machine_id: int
    technician_name: str
    maintenance_type: str
    description: str
    status: str
    performed_at: datetime

    class Config:
        from_attributes = True