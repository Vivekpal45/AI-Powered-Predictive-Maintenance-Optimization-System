import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  Cpu,
  FileText,
  History,
  LogOut,
  Play,
  Plus,
  ShieldCheck,
  Wrench,
} from "lucide-react";
import api from "./api";

export default function App() {
  const [token, setToken] = useState(localStorage.getItem("token") || "");
  const [user, setUser] = useState(JSON.parse(localStorage.getItem("user") || "null"));
  const [email, setEmail] = useState("teamc@factory.com");
  const [password, setPassword] = useState("Admin@123");
  const [authError, setAuthError] = useState("");

  const [summary, setSummary] = useState(null);
  const [machines, setMachines] = useState([]);
  const [selectedCode, setSelectedCode] = useState("");
  const [latestReading, setLatestReading] = useState(null);
  const [latestPrediction, setLatestPrediction] = useState(null);
  const [predHistory, setPredHistory] = useState([]);
  const [diagnosis, setDiagnosis] = useState(null);
  const [maintenanceLogs, setMaintenanceLogs] = useState([]);
  const [loadingSim, setLoadingSim] = useState(false);

  // Add Machine state
  const [showAddMachine, setShowAddMachine] = useState(false);
  const [newMachine, setNewMachine] = useState({
    machine_code: "",
    name: "",
    machine_type: "M",
    location: "Production Unit B",
    status: "Active",
  });

  // Maintenance Form state
  const [maintForm, setMaintForm] = useState({
    maintenance_type: "Corrective",
    status: "Completed",
    description: "",
  });
  const [savingMaint, setSavingMaint] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setAuthError("");
    try {
      const res = await api.post("/api/auth/login", { email, password });
      localStorage.setItem("token", res.data.access_token);
      localStorage.setItem("user", JSON.stringify(res.data.user));
      setToken(res.data.access_token);
      setUser(res.data.user);
    } catch (err) {
      setAuthError(err.response?.data?.detail || "Login failed. Check backend server.");
    }
  };

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setToken("");
    setUser(null);
  };

  const loadMachineDetails = async (code) => {
    try {
      const [readRes, predRes, maintRes] = await Promise.all([
        api.get(`/api/machines/${code}/sensor-readings?limit=1`),
        api.get(`/api/machines/${code}/predictions?limit=5`),
        api.get(`/api/machines/${code}/maintenance`),
      ]);
      setLatestReading(readRes.data[0] || null);
      setLatestPrediction(predRes.data[0] || null);
      setPredHistory(predRes.data || []);
      setMaintenanceLogs(maintRes.data || []);

      if (readRes.data.length > 0) {
        const diagRes = await api.get(`/api/machines/${code}/ai-diagnosis`);
        setDiagnosis(diagRes.data);
      } else {
        setDiagnosis(null);
      }
    } catch {
      setLatestReading(null);
      setLatestPrediction(null);
      setPredHistory([]);
      setDiagnosis(null);
    }
  };

  const loadDashboardData = async (codeToSelect = selectedCode) => {
    try {
      const [sumRes, machRes] = await Promise.all([
        api.get("/api/dashboard/summary"),
        api.get("/api/machines/"),
      ]);
      setSummary(sumRes.data);
      setMachines(machRes.data);

      const targetCode = codeToSelect || machRes.data[0]?.machine_code || "";
      if (targetCode) {
        setSelectedCode(targetCode);
        await loadMachineDetails(targetCode);
      }
    } catch (err) {
      if (err.response?.status === 401) handleLogout();
    }
  };

  useEffect(() => {
    if (token) loadDashboardData();
  }, [token]);

  const handleSelectMachine = async (code) => {
    setSelectedCode(code);
    await loadMachineDetails(code);
  };

  const handleSimulate = async (mode) => {
    if (!selectedCode) return;
    setLoadingSim(true);
    try {
      await api.post(`/api/machines/${selectedCode}/simulate?mode=${mode}`);
      const sumRes = await api.get("/api/dashboard/summary");
      setSummary(sumRes.data);
      await loadMachineDetails(selectedCode);
    } finally {
      setLoadingSim(false);
    }
  };

  const handleCreateMachine = async (e) => {
    e.preventDefault();
    try {
      await api.post("/api/machines/", newMachine);
      const createdCode = newMachine.machine_code;
      setShowAddMachine(false);
      setNewMachine({
        machine_code: "",
        name: "",
        machine_type: "M",
        location: "Production Unit B",
        status: "Active",
      });
      await loadDashboardData(createdCode);
    } catch (err) {
      alert(err.response?.data?.detail || "Error creating machine");
    }
  };

  const handleLogMaintenance = async (e) => {
    e.preventDefault();
    if (!selectedCode || !maintForm.description.trim()) return;
    setSavingMaint(true);
    try {
      await api.post(`/api/machines/${selectedCode}/maintenance`, maintForm);
      setMaintForm({ maintenance_type: "Corrective", status: "Completed", description: "" });
      const maintRes = await api.get(`/api/machines/${selectedCode}/maintenance`);
      setMaintenanceLogs(maintRes.data || []);
    } catch (err) {
      alert(err.response?.data?.detail || "Failed to log maintenance");
    } finally {
      setSavingMaint(false);
    }
  };

  if (!token) {
    return (
      <div className="login-wrapper">
        <form className="login-card" onSubmit={handleLogin}>
          <h2>Predictive Maintenance AI</h2>
          <p>Industrial Health Monitoring & RAG Copilot</p>
          {authError && <div className="error-msg">{authError}</div>}
          <div className="form-group">
            <label>Email</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Password</label>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <button type="submit" className="btn btn-primary btn-full">Sign In</button>
        </form>
      </div>
    );
  }

  const activeMachine = machines.find((m) => m.machine_code === selectedCode);

  return (
    <div>
      <header className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <Cpu color="#3b82f6" />
          <strong>AI Predictive Maintenance System</strong>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
          <span style={{ fontSize: "13px", color: "#94a3b8" }}>
            {user?.name} ({user?.role})
          </span>
          <button className="btn btn-secondary" onClick={handleLogout}>
            <LogOut size={15} /> Logout
          </button>
        </div>
      </header>

      <div className="container">
        {summary && (
          <div className="kpi-grid">
            <div className="kpi-card"><span>Total Machines</span><h3>{summary.total_machines}</h3></div>
            <div className="kpi-card"><span>Healthy</span><h3 style={{ color: "#10b981" }}>{summary.healthy_machines}</h3></div>
            <div className="kpi-card"><span>Warning</span><h3 style={{ color: "#f59e0b" }}>{summary.warning_machines}</h3></div>
            <div className="kpi-card"><span>Critical</span><h3 style={{ color: "#ef4444" }}>{summary.critical_machines}</h3></div>
            <div className="kpi-card"><span>Active Anomalies</span><h3 style={{ color: "#f87171" }}>{summary.active_anomalies}</h3></div>
          </div>
        )}

        <div className="main-grid">
          {/* LEFT SIDEBAR: MACHINE FLEET + RECENT HEALTH HISTORY */}
          <div>
            <div className="panel">
              <div className="panel-header">
                <strong>Machine Fleet</strong>
                <button className="btn btn-primary" onClick={() => setShowAddMachine(!showAddMachine)}>
                  <Plus size={15} /> Add
                </button>
              </div>

              {showAddMachine && (
                <form
                  onSubmit={handleCreateMachine}
                  style={{ marginBottom: "14px", padding: "10px", background: "#0f172a", borderRadius: "8px" }}
                >
                  <div className="form-group">
                    <input
                      placeholder="Code (e.g. M002)"
                      value={newMachine.machine_code}
                      onChange={(e) => setNewMachine({ ...newMachine, machine_code: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <input
                      placeholder="Machine Name"
                      value={newMachine.name}
                      onChange={(e) => setNewMachine({ ...newMachine, name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <select
                      value={newMachine.machine_type}
                      onChange={(e) => setNewMachine({ ...newMachine, machine_type: e.target.value })}
                    >
                      <option value="L">Type L (Low Duty)</option>
                      <option value="M">Type M (Medium Duty)</option>
                      <option value="H">Type H (Heavy Duty)</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <input
                      placeholder="Location"
                      value={newMachine.location}
                      onChange={(e) => setNewMachine({ ...newMachine, location: e.target.value })}
                      required
                    />
                  </div>
                  <button type="submit" className="btn btn-success btn-full">Save Machine</button>
                </form>
              )}

              {machines.map((m) => (
                <div
                  key={m.id}
                  className={`machine-item ${m.machine_code === selectedCode ? "active" : ""}`}
                  onClick={() => handleSelectMachine(m.machine_code)}
                >
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <strong>{m.machine_code}</strong>
                    <span style={{ fontSize: "12px", color: "#94a3b8" }}>Type {m.machine_type}</span>
                  </div>
                  <div style={{ fontSize: "13px", marginTop: "4px" }}>{m.name}</div>
                  <div style={{ fontSize: "12px", color: "#64748b" }}>{m.location}</div>
                </div>
              ))}
            </div>

            {predHistory.length > 0 && (
              <div className="panel">
                <div className="panel-header">
                  <strong style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <History size={16} color="#3b82f6" /> Recent Health Logs
                  </strong>
                </div>
                {predHistory.map((p) => (
                  <div
                    key={p.id}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "8px 10px",
                      background: "#0f172a",
                      borderRadius: "6px",
                      marginBottom: "8px",
                      fontSize: "13px",
                    }}
                  >
                    <span>#{p.id} • {p.condition}</span>
                    <strong style={{ color: p.health_score >= 75 ? "#10b981" : p.health_score >= 50 ? "#f59e0b" : "#ef4444" }}>
                      {p.health_score}/100
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* RIGHT MAIN WORKSPACE */}
          <div>
            {activeMachine && (
              <>
                {/* 1. TELEMETRY & ML HEALTH PANEL */}
                <div className="panel">
                  <div className="panel-header">
                    <div>
                      <h3>{activeMachine.name} ({activeMachine.machine_code})</h3>
                      <small style={{ color: "#94a3b8" }}>
                        {activeMachine.location} • Status: {activeMachine.status}
                      </small>
                    </div>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button className="btn btn-success" disabled={loadingSim} onClick={() => handleSimulate("normal")}>
                        <Play size={14} /> Simulate Normal
                      </button>
                      <button className="btn btn-danger" disabled={loadingSim} onClick={() => handleSimulate("faulty")}>
                        <AlertTriangle size={14} /> Simulate Faulty
                      </button>
                    </div>
                  </div>

                  {latestPrediction ? (
                    <div
                      style={{
                        marginTop: "14px",
                        padding: "14px",
                        background: "#0f172a",
                        borderRadius: "8px",
                        border: "1px solid #334155",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div>
                          <small style={{ color: "#94a3b8" }}>Machine Health Score</small>
                          <h2
                            style={{
                              fontSize: "30px",
                              color:
                                latestPrediction.health_score >= 75
                                  ? "#10b981"
                                  : latestPrediction.health_score >= 50
                                  ? "#f59e0b"
                                  : "#ef4444",
                            }}
                          >
                            {latestPrediction.health_score} / 100 ({latestPrediction.condition})
                          </h2>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <span className={`badge badge-${latestPrediction.risk_level.toLowerCase()}`}>
                            RISK: {latestPrediction.risk_level}
                          </span>
                          <div style={{ fontSize: "13px", marginTop: "6px", color: "#cbd5e1" }}>
                            Failure Prob: {(latestPrediction.failure_probability * 100).toFixed(0)}% | Anomaly:{" "}
                            {latestPrediction.is_anomaly ? "YES" : "NO"}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p style={{ color: "#94a3b8", marginTop: "12px" }}>
                      Click "Simulate Normal" or "Simulate Faulty" to generate live telemetry.
                    </p>
                  )}

                  {latestReading && (
                    <div className="sensor-grid">
                      <div className="sensor-box"><small>Air Temp</small><strong>{latestReading.air_temp_c} °C</strong></div>
                      <div className="sensor-box"><small>Process Temp</small><strong>{latestReading.process_temp_c} °C</strong></div>
                      <div className="sensor-box"><small>Temp Diff (ΔT)</small><strong>{latestReading.temp_diff_c} °C</strong></div>
                      <div className="sensor-box"><small>Speed</small><strong>{latestReading.rpm} RPM</strong></div>
                      <div className="sensor-box"><small>Torque</small><strong>{latestReading.torque} Nm</strong></div>
                      <div className="sensor-box"><small>Tool Wear</small><strong>{latestReading.tool_wear} min</strong></div>
                      <div className="sensor-box"><small>Power</small><strong>{latestReading.power_w} W</strong></div>
                    </div>
                  )}
                </div>

                {/* 2. AI RAG DIAGNOSIS & SOP COPILOT PANEL */}
                <div className="panel">
                  <div className="panel-header">
                    <strong style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "16px" }}>
                      <Bot size={18} color="#3b82f6" /> AI RAG Diagnosis & SOP Copilot
                    </strong>
                    {diagnosis?.safety_notice && (
                      <span style={{ fontSize: "12px", color: "#fbbf24", display: "flex", alignItems: "center", gap: "4px" }}>
                        <ShieldCheck size={14} /> LOTO Verified
                      </span>
                    )}
                  </div>

                  {diagnosis ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                      <div
                        style={{
                          background: "#0f172a",
                          padding: "12px 14px",
                          borderRadius: "8px",
                          borderLeft: "4px solid #3b82f6",
                          fontSize: "14px",
                          lineHeight: "1.5",
                        }}
                      >
                        {diagnosis.ai_explanation}
                      </div>

                      {diagnosis.root_causes?.length > 0 && (
                        <div>
                          <strong style={{ fontSize: "13px", color: "#fca5a5" }}>Detected Root Causes:</strong>
                          <ul style={{ marginLeft: "18px", marginTop: "6px", fontSize: "13px", color: "#cbd5e1", lineHeight: "1.6" }}>
                            {diagnosis.root_causes.map((rc, idx) => (
                              <li key={idx}>{rc}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {diagnosis.recommended_actions?.length > 0 && (
                        <div>
                          <strong style={{ fontSize: "13px", color: "#6ee7b7" }}>Recommended SOP Actions:</strong>
                          <ul style={{ marginLeft: "18px", marginTop: "6px", fontSize: "13px", color: "#cbd5e1", lineHeight: "1.6" }}>
                            {diagnosis.recommended_actions.map((act, idx) => (
                              <li key={idx}>{act}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {diagnosis.cited_sops?.length > 0 && (
                        <div>
                          <small style={{ color: "#94a3b8", display: "block", marginBottom: "6px" }}>
                            Retrieved Knowledge Base Citations:
                          </small>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                            {diagnosis.cited_sops.map((sop, idx) => (
                              <span
                                key={idx}
                                style={{
                                  background: "#0f172a",
                                  border: "1px solid #334155",
                                  padding: "5px 10px",
                                  borderRadius: "6px",
                                  fontSize: "12px",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "5px",
                                }}
                              >
                                <FileText size={13} color="#60a5fa" />
                                {sop.source_file} ({sop.section})
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <p style={{ fontSize: "13px", color: "#94a3b8" }}>
                      Simulate a sensor reading to generate automated SOP-backed root-cause diagnosis.
                    </p>
                  )}
                </div>

                {/* 3. HUMAN-IN-THE-LOOP MAINTENANCE LOG PANEL */}
                <div className="panel">
                  <div className="panel-header">
                    <strong style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "16px" }}>
                      <Wrench size={18} color="#10b981" /> Technician Maintenance Log
                    </strong>
                  </div>

                  <form
                    onSubmit={handleLogMaintenance}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "150px 150px 1fr auto",
                      gap: "8px",
                      marginBottom: "14px",
                    }}
                  >
                    <select
                      value={maintForm.maintenance_type}
                      onChange={(e) => setMaintForm({ ...maintForm, maintenance_type: e.target.value })}
                    >
                      <option value="Corrective">Corrective</option>
                      <option value="Preventive">Preventive</option>
                    </select>
                    <select
                      value={maintForm.status}
                      onChange={(e) => setMaintForm({ ...maintForm, status: e.target.value })}
                    >
                      <option value="Completed">Completed</option>
                      <option value="Scheduled">Scheduled</option>
                      <option value="In Progress">In Progress</option>
                    </select>
                    <input
                      placeholder="Action taken (e.g., Replaced cutting tool insert & greased bearing)"
                      value={maintForm.description}
                      onChange={(e) => setMaintForm({ ...maintForm, description: e.target.value })}
                      required
                    />
                    <button type="submit" className="btn btn-success" disabled={savingMaint}>
                      <CheckCircle2 size={14} /> Log
                    </button>
                  </form>

                  {maintenanceLogs.length > 0 ? (
                    maintenanceLogs.map((log) => (
                      <div
                        key={log.id}
                        style={{
                          padding: "10px 12px",
                          background: "#0f172a",
                          border: "1px solid #334155",
                          borderRadius: "8px",
                          marginBottom: "8px",
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: "13px",
                        }}
                      >
                        <div>
                          <strong>[{log.maintenance_type}]</strong> {log.description}
                          <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "3px" }}>
                            Technician: {log.technician_name} • {new Date(log.performed_at).toLocaleString()}
                          </div>
                        </div>
                        <span className="badge badge-low">{log.status}</span>
                      </div>
                    ))
                  ) : (
                    <p style={{ fontSize: "13px", color: "#94a3b8" }}>No maintenance records logged yet for {activeMachine.machine_code}.</p>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}