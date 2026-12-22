# AI-Powered Predictive Maintenance & Optimization System

An end-to-end industrial predictive maintenance platform combining **Machine Learning**, **FastAPI**, **Retrieval-Augmented Generation (RAG)**, and a **React Dashboard** to monitor multi-machine fleets, simulate progressive wear, warn teams before breakdowns, and record closed-loop repairs.

---

## Overview

Since no physical industrial hardware is attached, the platform generates simulated sensor telemetry across multiple registered machines. As each machine completes more operating cycles, cumulative wear increases and its condition gradually deteriorates from normal operation into warning, critical, and shutdown states. If engineers intervene and log a completed repair during warning or critical stages, tool wear resets and the machine returns to normal `Active` operation; otherwise, reaching the breakdown threshold triggers automatic shutdown. All readings, predictions, SOP recommendations, and repairs are tracked in persistent logs.

---

## Key Features

- **Multi-Machine Fleet & Business KPIs:** Manage multiple industrial units across duty classes (`L`, `M`, `H`) via **`+ Add`**, with fleet-wide KPIs for `Total Machines`, `Healthy`, `Warning`, `Critical`, `Active Anomalies`, plus illustrative ROI estimates (`Downtime Saved` and `Est. Cost Saved`).
- **Real-Time Telemetry, Simulation & Export:**
  - Simulates and logs 7 physical/derived parameters: `Air Temp`, `Process Temp`, `Temp Diff (ΔT)`, `Speed (RPM)`, `Torque`, `Tool Wear`, and `Power (W)`.
  - Controls include fleet-wide **`Live Stream`** (configurable polling interval, e.g., `Slow (5s)`), manual wear stepping (**`+1 Cycle`**, **`+5 Cycles`**), scenario injection (**`Simulate Normal`**, **`Simulate Warning`**, **`Simulate Faulty`**), and **`Export CSV`** for audit reports.
- **ML Health Scoring, Signal Quality & RUL:**
  - Uses Scikit-learn / XGBoost models (`ml/ml_artifacts.joblib`) to output anomaly status, failure probability, risk level (`LOW` / `MEDIUM` / `HIGH`), condition label (e.g., `Excellent`, `Poor`, `Critical`), and a `0–100` Health Score.
  - Includes a **`Signal: Sensors Healthy`** data-quality indicator (checks for abnormal sensor behavior) and **Recent Health Logs** to trace degradation and recovery over time.
  - Tracks **Estimated Remaining Useful Life (RUL)** in minutes and cycles against a `200 min` tool-wear limit (auto-shutdown at `235 min`) with spare-part inspection hints.
- **Physics-Based Failure Mode Diagnostics (AI4I-Style):** Monitors `TWF` (Tool Wear Failure), `HDF` (Heat Dissipation Failure), `PWF` (Power Failure; `3.5–9.0 kW` safe window), and `OSF` (Overstrain Failure; `tool_wear × torque`, e.g., `12,000` limit for Type `M`).
- **Explainable Trends & Root-Cause Attribution:**
  - **Live Machine Condition Trend** chart with toggleable **`Health vs Risk`** and **`Sensor Drift`** views, plotted against **Warning (`75`)** and **Critical (`50`)** thresholds.
  - **Root-Cause Sensor Stress Attribution (%)** bar chart comparing threshold utilization across `Tool Wear`, `Torque Load`, `Overstrain`, `Thermal ΔT Risk`, and `Low RPM Risk`.
- **AI RAG Diagnosis & SOP Copilot:** Retrieves relevant sections from internal Markdown manuals (`docs/*.md`) using TF-IDF & Cosine Similarity (with optional Gemini synthesis via `GEMINI_API_KEY`) to display a diagnostic summary, **Detected Root Causes**, **Recommended SOP Actions**, **Retrieved Knowledge Base Citations**, and a **`LOTO Verified`** (Lockout/Tagout) safety badge.
- **Closed-Loop Technician Maintenance Log:** Log `Preventive` or `Corrective` actions with status tracking (e.g., `Completed`), technician name, failure-mode tags (such as `[TWF, HDF, PWF, OSF]`), health score snapshots, and timestamps. Logging a **`Completed`** repair automatically resets wear and returns the machine to `Active` status.
- **JWT Authentication, RBAC & Auto Admin Seeding:** Role-based login (`admin`, `engineer`, `operator`) using JWT (`python-jose`), automatic default admin seeding on fresh cloud databases (`seed_default_admin()`), and configurable `CORS_ORIGINS`.

---

## Lifecycle States & Failure Diagnostics

| Lifecycle State | Description |
| :--- | :--- |
| **Active** | Normal operating zone with healthy readings and low wear. |
| **Warning** | Early degradation warning (`Health Score` dipping near/below `75`)—ideal window for preventive maintenance. |
| **Critical** | High failure risk (`Health Score` below `50`)—requires immediate technician intervention. |
| **Shutdown** | Automatic halt triggered when cumulative `tool_wear` reaches **`235 min`** without repair. |

| Failure Mode | Trigger Logic (AI4I-Style) |
| :--- | :--- |
| **TWF** (Tool Wear Failure) | Tool wear approaches or exceeds the `200 min` wear limit. |
| **HDF** (Heat Dissipation Failure) | Abnormal thermal differential (`ΔT`) combined with low rotational speed (`RPM`). |
| **PWF** (Power Failure) | Derived mechanical power falls outside the `3.5–9.0 kW` safe operating window. |
| **OSF** (Overstrain Failure) | `tool_wear × torque` exceeds the duty-class threshold (`12,000` for Type `M`). |

---

## Project Structure

```text
ai-predictive-maintenance/
├── backend/
│   └── app/
│       ├── api/            # auth, machines, sensors, maintenance, rag routers
│       ├── core/           # config and password/JWT security helpers
│       ├── db/             # SQLAlchemy database engine & session setup
│       ├── models/         # ORM tables (users, machines, sensor_readings, predictions, maintenance_records)
│       ├── services/       # ML inference and RAG diagnosis services
│       └── main.py         # FastAPI entry point, CORS_ORIGINS, seed_default_admin(), health & test-predict routes
├── data/                   # Industrial telemetry dataset (AI4I 2020)
├── docs/                   # Technical SOP manuals (motor_maintenance_manual.md, thermal_cooling_sop.md, power_electrical_sop.md)
├── frontend/
│   ├── src/
│   │   ├── App.jsx         # Fleet dashboard, simulation controls, charts, RAG Copilot & maintenance log UI
│   │   └── api.js          # Axios client configured with VITE_API_URL & Bearer token handling
│   └── package.json        # Frontend dependencies & Vite scripts
├── ml/                     # Feature engineering, training scripts, and ml_artifacts.joblib
├── requirements.txt        # Python dependencies
├── test_e2e_ui.py          # Playwright end-to-end UI test script
└── README.md
```

---

## Tech Stack

- **Backend:** Python, FastAPI, Uvicorn, SQLAlchemy, SQLite, Pydantic, JWT (`python-jose`)
- **Machine Learning & RAG:** Scikit-learn, XGBoost, Joblib, NumPy, Pandas, SciPy, TF-IDF Vectorizer, Cosine Similarity, Google Gemini API (optional synthesis)
- **Frontend:** React, Vite, Axios, Lucide Icons
- **Testing & Deployment:** Playwright (`test_e2e_ui.py`), Vercel (Frontend), Render (Backend)

---

## Local Setup & Run Instructions

### 1. Backend Setup (FastAPI + ML + RAG)
```bash
python -m venv venv
venv\Scripts\activate
pip install -r requirements.txt
uvicorn backend.app.main:app --reload
```
- API Server: `http://127.0.0.1:8000`
- Health Check: `GET http://127.0.0.1:8000/`
- Interactive API Docs (Swagger UI): `http://127.0.0.1:8000/docs`
- Direct ML Test Endpoint: `POST http://127.0.0.1:8000/api/ml/test-predict`

### 2. Frontend Setup (React Dashboard)
```bash
cd frontend
npm install
npm run dev
```
- Dashboard URL: `http://localhost:5173`

### 3. End-to-End UI Test (Optional)
```bash
python test_e2e_ui.py
```

---

## Environment Variables

### Backend (`.env` locally or Render Environment tab)
| Variable | Default / Example | Purpose |
| :--- | :--- | :--- |
| `SECRET_KEY` | Strong random hex string | Signs JWT access tokens. |
| `GEMINI_API_KEY` | Optional | Enables Gemini LLM synthesis for the RAG SOP Copilot. |
| `DEFAULT_ADMIN_EMAIL` | `teamc@factory.com` | Email seeded automatically on empty databases. |
| `DEFAULT_ADMIN_PASSWORD` | `Admin@123` | Password seeded on empty databases (override in production). |
| `DEFAULT_ADMIN_NAME` | `Team C Admin` | Display name for the seeded admin account. |
| `CORS_ORIGINS` | `*` (if unset) | Comma-separated allowed frontend origins (e.g., Vercel URL). |
| `PYTHON_VERSION` | `3.10.9` | Recommended Python runtime on Render to match local ML wheels. |

### Frontend (`frontend/.env` or Vercel Environment Variables)
| Variable | Default / Example | Purpose |
| :--- | :--- | :--- |
| `VITE_API_URL` | `http://127.0.0.1:8000` (local fallback) | Live FastAPI backend URL (set to your Render URL in production). |

---

## API Modules

The FastAPI backend exposes modular routers under `backend/app/api/` (`auth`, `machines`, `sensors`, `maintenance`, `rag`), alongside:
- `GET /` — Service health status and project name
- `POST /api/ml/test-predict` — Direct ML inference check using raw sensor JSON (`machine_type`, `air_temp_c`, `process_temp_c`, `rpm`, `torque`, `tool_wear`)

Full request/response schemas and interactive testing are available at `/docs`.

---

## Deployment (Vercel + Render)

- **Frontend (Vercel):** Connected directly to the `main` branch on GitHub for automatic preview and production builds. Set **`VITE_API_URL`** to your Render backend URL.
- **Backend (Render Web Service — `predictive-maintenance-api`):**
  - Live URL: `https://predictive-maintenance-api-k8gn.onrender.com`
  - **Root Directory:** *(leave blank)*
  - **Build Command:** `pip install -r requirements.txt`
  - **Start Command:** `python -m uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT`
  - **Notes:**
    - Render's free-tier filesystem is ephemeral, so local SQLite data may reset on restart or redeploy; `seed_default_admin()` ensures login remains available immediately.
    - Keep ML dependencies (`scikit-learn`, `numpy`, `pandas`, `scipy`, `joblib`, `xgboost`) pinned in `requirements.txt` to match the local training environment and avoid `joblib` deserialization errors (`TypeError` in `sklearn/tree/_tree.pyx`) on startup. *(Note: pinning these exact versions in `requirements.txt` is currently pending for the latest `main` commit `806c248`.)*

---

## Demo Workflow

1. Sign in using the default admin credentials (`teamc@factory.com` / `Admin@123`).
2. Add or select a machine from the **Machine Fleet** sidebar (e.g., `M001` or `M002`).
3. Toggle **Live Stream**, click **`+1 Cycle` / `+5 Cycles`**, or trigger **Simulate Warning** / **Simulate Faulty** to watch live telemetry, RUL, failure mode diagnostics (`TWF`, `HDF`, `PWF`, `OSF`), condition trends, and stress attribution update.
4. Watch the machine escalate from `Active` → `Warning` → `Critical` (or `Shutdown` if tool wear hits `235 min` without repair).
5. Open the **AI RAG Diagnosis & SOP Copilot** panel to review root causes, SOP recommendations, cited manuals, and LOTO guidance.
6. Log a **Completed** repair in the **Technician Maintenance Log** (Preventive or Corrective) to reset wear, restore the machine to `Active`, preserve audit history, and optionally download telemetry via **Export CSV**.