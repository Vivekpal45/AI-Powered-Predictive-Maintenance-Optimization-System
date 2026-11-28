from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text
from backend.app.db.database import Base

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(100), nullable=False)
    email = Column(String(120), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    role = Column(String(30), default="operator")  # admin, engineer, operator
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

class Machine(Base):
    __tablename__ = "machines"
    id = Column(Integer, primary_key=True, index=True)
    machine_code = Column(String(50), unique=True, index=True, nullable=False)  # e.g., M001
    name = Column(String(100), nullable=False)
    machine_type = Column(String(10), default="M")  # L, M, H (matches AI4I dataset)
    location = Column(String(100), nullable=False)
    status = Column(String(30), default="Active")  # Active, Inactive
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

class SensorReading(Base):
    __tablename__ = "sensor_readings"
    id = Column(Integer, primary_key=True, index=True)
    machine_id = Column(Integer, ForeignKey("machines.id"), nullable=False)
    air_temp_c = Column(Float, nullable=False)
    process_temp_c = Column(Float, nullable=False)
    temp_diff_c = Column(Float, nullable=False)
    rpm = Column(Float, nullable=False)
    torque = Column(Float, nullable=False)
    tool_wear = Column(Float, nullable=False)
    power_w = Column(Float, nullable=False)
    recorded_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

class Prediction(Base):
    __tablename__ = "predictions"
    id = Column(Integer, primary_key=True, index=True)
    machine_id = Column(Integer, ForeignKey("machines.id"), nullable=False)
    reading_id = Column(Integer, ForeignKey("sensor_readings.id"), nullable=False)
    is_anomaly = Column(Boolean, nullable=False)
    anomaly_score = Column(Float, nullable=False)
    failure_probability = Column(Float, nullable=False)
    risk_level = Column(String(20), nullable=False)
    health_score = Column(Integer, nullable=False)
    condition = Column(String(30), nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))

class MaintenanceRecord(Base):
    __tablename__ = "maintenance_records"
    id = Column(Integer, primary_key=True, index=True)
    machine_id = Column(Integer, ForeignKey("machines.id"), nullable=False)
    technician_name = Column(String(100), nullable=False)
    maintenance_type = Column(String(50), nullable=False)  # Preventive, Corrective
    description = Column(Text, nullable=False)
    status = Column(String(30), default="Completed")
    performed_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))