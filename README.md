# AI-Powered Predictive Maintenance & Optimization System

An end-to-end industrial predictive maintenance platform combining **Machine Learning**, **FastAPI**, **Retrieval-Augmented Generation (RAG)**, and a **React Dashboard** to monitor equipment health, detect anomalies, and recommend SOP-backed repair actions.

---

## Key Features

- **Real-Time Telemetry & Simulation:** Ingests and simulates industrial sensor metrics (`Air Temp`, `Process Temp`, `ΔT`, `RPM`, `Torque`, `Tool Wear`, `Mechanical Power`).
- **ML Health Scoring & Anomaly Detection:** Evaluates machine state using Scikit-learn models to predict anomaly status, failure probability, risk level (`LOW` / `MEDIUM` / `HIGH`), and a `0–100` Health Score.
- **RAG SOP Diagnosis Copilot:** Retrieves relevant sections from technical maintenance manuals (`docs/*.md`) using TF-IDF & Cosine Similarity (with optional Gemini LLM synthesis) to explain root causes (`TWF`, `OSF`, `HDF`, `PWF`) and Lockout/Tagout (LOTO) procedures.
- **Human-in-the-Loop Maintenance Logs:** Technicians can log preventive/corrective maintenance actions with timestamps and audit trails.
- **JWT Authentication & RBAC:** Secure login and role-based access (`admin`, `engineer`, `operator`).

---

## Project Structure

```text
ai-predictive-maintenance/
├── backend/          # FastAPI routes, JWT auth, SQLAlchemy models, ML & RAG services
├── data/             # Industrial telemetry dataset (AI4I 2020)
├── docs/             # Technical maintenance SOP manuals (Markdown knowledge base)
├── frontend/         # React + Vite interactive monitoring dashboard
├── ml/               # Feature engineering, model training, and saved model artifacts
└── requirements.txt  # Python dependencies
```

---

## Tech Stack

- **Backend:** Python, FastAPI, SQLAlchemy, SQLite, Pydantic, JWT (`python-jose`)
- **Machine Learning & RAG:** Scikit-learn, NumPy, Pandas, TF-IDF Vectorizer, Cosine Similarity
- **Frontend:** React, Vite, Axios, Lucide Icons

---

## Setup & Run Instructions

### 1. Backend Setup (FastAPI + ML + RAG)
```bash
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
uvicorn backend.app.main:app --reload
```
- API Server: `http://127.0.0.1:8000`
- Interactive API Docs (Swagger UI): `http://127.0.0.1:8000/docs`

### 2. Frontend Setup (React Dashboard)
```bash
cd frontend
npm install
npm run dev
```
- Dashboard URL: `http://localhost:5173`

---

## Demo Workflow

1. Sign in at `http://localhost:5173` using default admin credentials (`teamc@factory.com` / `Admin@123`).
2. Select or add a machine (e.g., `M001`) and click **Simulate Faulty** to trigger ML anomaly detection and low health scoring.
3. Inspect the **AI RAG Diagnosis & SOP Copilot** panel for root causes, cited SOP manuals, and interactive Q&A.
4. Record a repair in the **Technician Maintenance Log** and click **Simulate Normal** to verify health score recovery.