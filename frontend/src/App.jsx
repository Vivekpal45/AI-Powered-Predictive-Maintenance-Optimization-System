import { useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  FastForward,
  FileText,
  Gauge,
  History,
  LogOut,
  Play,
  Plus,
  Power,
  ShieldCheck,
  TrendingUp,
  Wrench,
  X,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import api from "./api";

const SHUTDOWN_WEAR_LIMIT = 235;

function statusToStage(status) {
  if (status === "Shutdown" || status === "Inactive") return "SHUTDOWN";
  if (status === "Critical") return "CRITICAL";
  if (status === "Warning") return "WARNING";
  return "HEALTHY";
}

// Industrial physics-based failure mode checks & threshold stress attribution (AI4I-style rules)
function analyzeIndustrialDiagnostics(reading, history = [], machineType = "M") {
  const air = Number(reading.air_temp_c ?? 0);
  const proc = Number(reading.process_temp_c ?? 0);
  const rpm = Number(reading.rpm ?? 0);
  const torque = Number(reading.torque ?? 0);
  const wear = Number(reading.tool_wear ?? 0);

  const typeKey = (machineType || "M").toUpperCase();
  const tempDiff = Number((proc - air).toFixed(1));
  const powerW = Math.round(torque * rpm * ((2 * Math.PI) / 60));
  const overstrain = Math.round(wear * torque);
  const overstrainLimit = typeKey === "H" ? 13000 : typeKey === "M" ? 12000 : 11000;

  const modes = [
    {
      code: "TWF",
      label: "Tool Wear Failure",
      metric: `${wear} / 200 min`,
      status: wear >= 200 ? "ACTIVE" : wear >= 145 ? "WATCH" : "OK",
      part: "Replace cutting tool insert",
    },
    {
      code: "HDF",
      label: "Heat Dissipation Failure",
      metric: `ΔT ${tempDiff}°C @ ${rpm} RPM`,
      status:
        tempDiff < 8.6 && rpm < 1380
          ? "ACTIVE"
          : tempDiff < 9.8 && rpm < 1440
          ? "WATCH"
          : "OK",
      part: "Inspect cooling fan / vents",
    },
    {
      code: "PWF",
      label: "Power Failure",
      metric: `${powerW} W (3.5–9.0 kW)`,
      status:
        powerW < 3500 || powerW > 9000
          ? "ACTIVE"
          : powerW < 4200 || powerW > 8000
          ? "WATCH"
          : "OK",
      part: "Check drive motor & feed load",
    },
    {
      code: "OSF",
      label: "Overstrain Failure",
      metric: `${overstrain.toLocaleString("en-IN")} / ${overstrainLimit.toLocaleString("en-IN")}`,
      status:
        overstrain > overstrainLimit
          ? "ACTIVE"
          : overstrain > overstrainLimit * 0.72
          ? "WATCH"
          : "OK",
      part: "Reduce torque & swap worn tool",
    },
  ];

  const activeModes = modes.filter((m) => m.status === "ACTIVE");
  const watchModes = modes.filter((m) => m.status === "WATCH");

  const rawStress = [
    {
      factor: "Tool Wear",
      value: Math.min(100, Math.max(0, Math.round((wear / 200) * 100))),
    },
    {
      factor: "Torque Load",
      value: Math.min(100, Math.max(0, Math.round((torque / 65) * 100))),
    },
    {
      factor: "Overstrain",
      value: Math.min(100, Math.max(0, Math.round((overstrain / overstrainLimit) * 100))),
    },
    {
      factor: "Thermal ΔT Risk",
      value: Math.min(100, Math.max(0, Math.round(((11.0 - tempDiff) / (11.0 - 7.8)) * 100))),
    },
    {
      factor: "Low RPM Risk",
      value: Math.min(100, Math.max(0, Math.round(((1520 - rpm) / (1520 - 1280)) * 100))),
    },
  ];

  const totalStress = rawStress.reduce((acc, item) => acc + item.value, 0) || 1;
  const stressData = rawStress.map((item) => ({
    ...item,
    share: Math.round((item.value / totalStress) * 100),
  }));

  // Compute observed wear slope over the latest monotonic run (ignores pre-repair history)
  let wearRate = 10;
  if (history && history.length >= 2) {
    const recent = history.slice(-6);
    let startIdx = recent.length - 1;
    while (
      startIdx > 0 &&
      Number(recent[startIdx].tool_wear ?? 0) >= Number(recent[startIdx - 1].tool_wear ?? 0)
    ) {
      startIdx -= 1;
    }
    const segment = recent.slice(startIdx);
    if (segment.length >= 2) {
      const firstWear = Number(segment[0]?.tool_wear ?? 0);
      const lastWear = Number(segment[segment.length - 1]?.tool_wear ?? 0);
      const delta = lastWear - firstWear;
      if (delta > 0) {
        wearRate = Math.min(25, Math.max(2, delta / (segment.length - 1)));
      }
    }
  }

  const remainingWearMin = Math.max(0, 200 - wear);
  const estCyclesLeft =
    remainingWearMin === 0 ? 0 : Math.max(1, Math.round(remainingWearMin / wearRate));
  const shutdownCyclesLeft =
    wear >= SHUTDOWN_WEAR_LIMIT
      ? 0
      : Math.max(1, Math.ceil((SHUTDOWN_WEAR_LIMIT - wear) / wearRate));
  const wearPct = Math.min(100, Math.round((wear / 200) * 100));

  const recommendedPart =
    activeModes[0]?.part || watchModes[0]?.part || "No spare parts needed — routine inspection";

  return {
    tempDiff,
    powerW,
    overstrain,
    overstrainLimit,
    modes,
    activeModes,
    watchModes,
    stressData,
    remainingWearMin,
    estCyclesLeft,
    shutdownCyclesLeft,
    wearRate: Number(wearRate.toFixed(1)),
    wearPct,
    recommendedPart,
  };
}

// Machine Fault vs. Stuck Sensor / Glitch check on recent telemetry window
function checkSensorQuality(readings) {
  if (!readings || readings.length < 4) {
    return {
      status: "WARMING_UP",
      label: "Collecting baseline",
      detail: "Need 4+ readings for flatline/spike check",
    };
  }
  const recent = readings.slice(-4);
  const allFlat = (key) => recent.every((r) => Number(r[key]) === Number(recent[0][key]));

  if (allFlat("rpm") && allFlat("torque") && allFlat("process_temp_c") && allFlat("tool_wear")) {
    return {
      status: "STUCK",
      label: "Possible Stuck Sensor",
      detail: "Last 4 readings identical — verify sensor wiring & calibration",
    };
  }

  const prev = recent[recent.length - 2];
  const curr = recent[recent.length - 1];
  const rpmJump = Math.abs(Number(curr.rpm) - Number(prev.rpm));
  const torqueJump = Math.abs(Number(curr.torque) - Number(prev.torque));
  const tempJump = Math.abs(Number(curr.air_temp_c) - Number(prev.air_temp_c));

  if (rpmJump > 500 || torqueJump > 42 || tempJump > 18) {
    return {
      status: "SPIKE",
      label: "Abrupt Sensor Jump",
      detail: "Sharp step change detected — cross-check signal noise",
    };
  }

  return {
    status: "VALID",
    label: "Sensors Healthy",
    detail: "Natural variance within expected limits",
  };
}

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
  const [readingHistory, setReadingHistory] = useState([]);
  const [latestPrediction, setLatestPrediction] = useState(null);
  const [predHistory, setPredHistory] = useState([]);
  const [diagnosis, setDiagnosis] = useState(null);
  const [maintenanceLogs, setMaintenanceLogs] = useState([]);
  const [loadingSim, setLoadingSim] = useState(false);
  const [chartTab, setChartTab] = useState("health"); // "health" | "sensors"

  // Fleet-wide live telemetry stream speed & lifecycle refs
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamIntervalMs, setStreamIntervalMs] = useState(3000);
  const streamLockRef = useRef(false);
  const machinesRef = useRef([]);
  const selectedCodeRef = useRef("");
  const lastAlertStageRef = useRef({});
  const dismissedStageRef = useRef({});
  const ragPanelRef = useRef(null);
  const maintPanelRef = useRef(null);

  // Alert, Recovery & Inline Notice State
  const [faultAlert, setFaultAlert] = useState(null);
  const [recoveryNotice, setRecoveryNotice] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [notifications, setNotifications] = useState([]);
  const [showNotifMenu, setShowNotifMenu] = useState(false);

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

  useEffect(() => {
    machinesRef.current = machines;
  }, [machines]);

  useEffect(() => {
    selectedCodeRef.current = selectedCode;
  }, [selectedCode]);

  const resetWorkspaceState = () => {
    selectedCodeRef.current = "";
    setSelectedCode("");
    setLatestReading(null);
    setReadingHistory([]);
    setLatestPrediction(null);
    setPredHistory([]);
    setDiagnosis(null);
    setMaintenanceLogs([]);
    setFaultAlert(null);
    setRecoveryNotice("");
    setActionNotice("");
    setIsStreaming(false);
  };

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
    resetWorkspaceState();
    machinesRef.current = [];
    setSummary(null);
    setMachines([]);
    setNotifications([]);
    lastAlertStageRef.current = {};
    dismissedStageRef.current = {};
    setShowNotifMenu(false);
    localStorage.removeItem("token");
    localStorage.removeItem("user");
    setToken("");
    setUser(null);
  };

  const buildAlertObject = (code, stage, pred, read, diagData = null) => {
    const wear = Number(read?.tool_wear ?? 0);
    const cyclesLeft =
      wear >= SHUTDOWN_WEAR_LIMIT
        ? 0
        : Math.max(1, Math.ceil((SHUTDOWN_WEAR_LIMIT - wear) / 10));
    const healthScore = pred?.health_score ?? 0;

    const baseMsg =
      diagData?.root_causes?.[0] ||
      diagData?.ai_explanation ||
      `Abnormal condition detected on ${code} (Health: ${healthScore}/100).`;

    const message =
      stage === "SHUTDOWN"
        ? "Machine automatically shut down after reaching breakdown limit. Log a Completed corrective maintenance record to repair and restart."
        : stage === "CRITICAL"
        ? `${baseMsg} Complete repair before automatic shutdown (~${cyclesLeft} cycle(s) left).`
        : `${baseMsg} Schedule repair soon to prevent escalation and shutdown.`;

    return {
      id: `${code}-${stage}-${Date.now()}`,
      machineCode: code,
      severity: stage,
      riskLevel: stage === "SHUTDOWN" ? "SHUTDOWN" : pred?.risk_level || stage,
      healthScore,
      message,
      time: new Date().toLocaleTimeString(),
      read: false,
    };
  };

  const loadMachineDetails = async (code, checkAlert = false, machineStatusOverride = null) => {
    try {
      const [readRes, predRes, maintRes] = await Promise.all([
        api.get(`/api/machines/${code}/sensor-readings?limit=12`),
        api.get(`/api/machines/${code}/predictions?limit=12`),
        api.get(`/api/machines/${code}/maintenance`),
      ]);
      if (selectedCodeRef.current && selectedCodeRef.current !== code) return null;

      const readings = readRes.data || [];
      const predictions = predRes.data || [];
      const currentPred = predictions[0] || null;
      const currentRead = readings[0] || null;
      const reversedReadings = [...readings].reverse();

      setLatestReading(currentRead);
      setReadingHistory(reversedReadings);
      setLatestPrediction(currentPred);
      setPredHistory(predictions);
      setMaintenanceLogs(maintRes.data || []);

      let diagData = null;
      if (readings.length > 0) {
        const diagRes = await api.get(`/api/machines/${code}/ai-diagnosis`);
        if (selectedCodeRef.current && selectedCodeRef.current !== code) return null;
        diagData = diagRes.data;
        setDiagnosis(diagData);
      } else {
        setDiagnosis(null);
      }

      if (currentPred) {
        let stage = statusToStage(machineStatusOverride || "Active");
        if (stage === "HEALTHY") {
          if (
            currentPred.health_score < 50 ||
            ["HIGH", "CRITICAL"].includes(currentPred.risk_level?.toUpperCase())
          ) {
            stage = "CRITICAL";
          } else if (
            currentPred.is_anomaly ||
            currentPred.health_score < 75 ||
            currentPred.risk_level?.toUpperCase() === "MEDIUM"
          ) {
            stage = "WARNING";
          }
        }

        const prevStage = lastAlertStageRef.current[code] || "HEALTHY";

        if (stage !== "HEALTHY") {
          const alertObj = buildAlertObject(code, stage, currentPred, currentRead, diagData);
          if (prevStage !== stage) {
            dismissedStageRef.current[code] = null;
            lastAlertStageRef.current[code] = stage;
            if (checkAlert) {
              setNotifications((prev) => [alertObj, ...prev].slice(0, 20));
            }
          }
          if (dismissedStageRef.current[code] !== stage) {
            setFaultAlert(alertObj);
          }
        } else {
          lastAlertStageRef.current[code] = "HEALTHY";
          dismissedStageRef.current[code] = null;
          setFaultAlert((prevAlert) =>
            prevAlert && prevAlert.machineCode === code ? null : prevAlert
          );
        }
      }

      return { reading: currentRead, history: reversedReadings };
    } catch {
      setLatestReading(null);
      setReadingHistory([]);
      setLatestPrediction(null);
      setPredHistory([]);
      setDiagnosis(null);
      return null;
    }
  };

  // Sync fleet KPIs, catch background machine alerts, and refresh active machine
  const syncFleetAndSelected = async (code, checkAlert = true) => {
    const [sumRes, machRes] = await Promise.all([
      api.get("/api/dashboard/summary"),
      api.get("/api/machines/"),
    ]);
    const machineList = machRes.data || [];
    setSummary(sumRes.data);
    setMachines(machineList);
    machinesRef.current = machineList;

    const activeCode = selectedCodeRef.current || code;

    if (checkAlert) {
      for (const m of machineList) {
        if (m.machine_code === activeCode) continue;
        const nextStage = statusToStage(m.status);
        const prevStage = lastAlertStageRef.current[m.machine_code] || "HEALTHY";

        if (nextStage === "HEALTHY") {
          lastAlertStageRef.current[m.machine_code] = "HEALTHY";
          dismissedStageRef.current[m.machine_code] = null;
        } else if (nextStage !== prevStage) {
          lastAlertStageRef.current[m.machine_code] = nextStage;
          dismissedStageRef.current[m.machine_code] = null;
          try {
            const [rRes, pRes] = await Promise.all([
              api.get(`/api/machines/${m.machine_code}/sensor-readings?limit=1`),
              api.get(`/api/machines/${m.machine_code}/predictions?limit=1`),
            ]);
            const bgAlert = buildAlertObject(
              m.machine_code,
              nextStage,
              pRes.data?.[0] || null,
              rRes.data?.[0] || null
            );
            setNotifications((prev) => [bgAlert, ...prev].slice(0, 20));
            setFaultAlert((prev) => prev || bgAlert);
          } catch {
            // Skip transient lookup failure
          }
        }
      }
    }

    const currentMachine = machineList.find((m) => m.machine_code === activeCode);
    if (currentMachine) {
      await loadMachineDetails(activeCode, checkAlert, currentMachine.status || "Active");
    }
    return currentMachine;
  };

  const loadDashboardData = async (codeToSelect = selectedCode) => {
    try {
      const [sumRes, machRes] = await Promise.all([
        api.get("/api/dashboard/summary"),
        api.get("/api/machines/"),
      ]);
      const machineList = machRes.data || [];
      setSummary(sumRes.data);
      setMachines(machineList);
      machinesRef.current = machineList;

      // Seed alert stages so page refresh does not emit duplicate bell notifications
      for (const m of machineList) {
        if (lastAlertStageRef.current[m.machine_code] === undefined) {
          lastAlertStageRef.current[m.machine_code] = statusToStage(m.status);
        }
      }

      const targetCode = codeToSelect || machineList[0]?.machine_code || "";
      if (targetCode) {
        const targetMachine = machineList.find((m) => m.machine_code === targetCode);
        setSelectedCode(targetCode);
        selectedCodeRef.current = targetCode;
        await loadMachineDetails(targetCode, false, targetMachine?.status || "Active");
        const anyRunnable = machineList.some(
          (m) => m.status !== "Shutdown" && m.status !== "Inactive"
        );
        setIsStreaming(anyRunnable);
      } else {
        resetWorkspaceState();
      }
    } catch (err) {
      if (err.response?.status === 401) handleLogout();
    }
  };

  useEffect(() => {
    if (token) loadDashboardData();
  }, [token]);

  const activeMachine = machines.find((m) => m.machine_code === selectedCode);
  const isShutdown =
    activeMachine?.status === "Shutdown" || activeMachine?.status === "Inactive";
  const hasRunnableMachine = machines.some(
    (m) => m.status !== "Shutdown" && m.status !== "Inactive"
  );

  // Fleet-wide live telemetry stream: updates every non-shutdown machine sequentially (SQLite-safe)
  useEffect(() => {
    if (!token || !isStreaming || !hasRunnableMachine) return;

    const intervalId = setInterval(async () => {
      if (streamLockRef.current) return;
      const runnable = machinesRef.current.filter(
        (m) => m.status !== "Shutdown" && m.status !== "Inactive"
      );
      if (runnable.length === 0) {
        setIsStreaming(false);
        return;
      }

      streamLockRef.current = true;
      try {
        for (const m of runnable) {
          try {
            await api.post(`/api/machines/${m.machine_code}/simulate?mode=auto&steps=1`);
          } catch {
            // Skip machine if it just shut down or hit transient delay
          }
        }
        setActionNotice("");
        const currentSelected = selectedCodeRef.current || runnable[0].machine_code;
        await syncFleetAndSelected(currentSelected, true);
      } catch {
        // Keep stream running across transient network hiccups
      } finally {
        streamLockRef.current = false;
      }
    }, streamIntervalMs);

    return () => clearInterval(intervalId);
  }, [token, isStreaming, streamIntervalMs, hasRunnableMachine]);

  const handleSelectMachine = async (code) => {
    const targetMachine = machines.find((m) => m.machine_code === code);
    setSelectedCode(code);
    selectedCodeRef.current = code;
    setActionNotice("");
    setFaultAlert(null);
    await loadMachineDetails(code, false, targetMachine?.status || "Active");
  };

  const handleSimulate = async (mode, steps = 1) => {
    if (!selectedCode) return;
    setLoadingSim(true);
    setActionNotice("");
    try {
      await api.post(`/api/machines/${selectedCode}/simulate?mode=${mode}&steps=${steps}`);
      await syncFleetAndSelected(selectedCode, true);
    } catch (err) {
      setActionNotice(err.response?.data?.detail || "Action blocked. Check machine status.");
      if (err.response?.status === 400) {
        await syncFleetAndSelected(selectedCode, true).catch(() => {});
      }
    } finally {
      setLoadingSim(false);
    }
  };

  const handleCreateMachine = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...newMachine,
        machine_code: newMachine.machine_code.trim(),
        name: newMachine.name.trim(),
        location: newMachine.location.trim(),
      };
      const res = await api.post("/api/machines/", payload);
      const createdCode = res.data?.machine_code || payload.machine_code;
      setShowAddMachine(false);
      setNewMachine({
        machine_code: "",
        name: "",
        machine_type: "M",
        location: "Production Unit B",
        status: "Active",
      });
      setFaultAlert(null);
      setRecoveryNotice("");
      setActionNotice("");
      lastAlertStageRef.current[createdCode] = "HEALTHY";
      dismissedStageRef.current[createdCode] = null;

      await api
        .post(`/api/machines/${createdCode}/simulate?mode=auto&steps=1`)
        .catch(() => {});
      await loadDashboardData(createdCode);
    } catch (err) {
      alert(err.response?.data?.detail || "Error creating machine");
    }
  };

  const handleLogMaintenance = async (e) => {
    e.preventDefault();
    if (!selectedCode || !maintForm.description.trim()) return;
    const isCompleted = maintForm.status === "Completed";
    setSavingMaint(true);
    setActionNotice("");
    try {
      await api.post(`/api/machines/${selectedCode}/maintenance`, maintForm);
      setMaintForm({ maintenance_type: "Corrective", status: "Completed", description: "" });

      if (isCompleted) {
        lastAlertStageRef.current[selectedCode] = "HEALTHY";
        dismissedStageRef.current[selectedCode] = null;
        setFaultAlert((prev) => (prev && prev.machineCode === selectedCode ? null : prev));
        await syncFleetAndSelected(selectedCode, false);
        setRecoveryNotice(
          `Maintenance completed — Machine ${selectedCode} repaired, tool wear reset, and healthy telemetry resumed.`
        );
        setTimeout(() => setRecoveryNotice(""), 5500);
        setIsStreaming(true);
      } else {
        const maintRes = await api.get(`/api/machines/${selectedCode}/maintenance`);
        setMaintenanceLogs(maintRes.data || []);
        setActionNotice(
          `Work order logged as "${maintForm.status}". Mark a maintenance record "Completed" to repair and restore ${selectedCode}.`
        );
      }
    } catch (err) {
      alert(err.response?.data?.detail || "Failed to log maintenance");
    } finally {
      setSavingMaint(false);
    }
  };

  const handlePrefillMaintenanceFromAlert = async () => {
    if (!faultAlert) return;
    const targetCode = faultAlert.machineCode;
    let diagForPrefill = activeDiag;

    if (targetCode !== selectedCode) {
      const targetMachine = machines.find((m) => m.machine_code === targetCode);
      setSelectedCode(targetCode);
      selectedCodeRef.current = targetCode;
      const loaded = await loadMachineDetails(targetCode, false, targetMachine?.status || "Active");
      if (loaded?.reading) {
        diagForPrefill = analyzeIndustrialDiagnostics(
          loaded.reading,
          loaded.history,
          targetMachine?.machine_type
        );
      }
    }

    const modeCodes = diagForPrefill?.activeModes?.length
      ? diagForPrefill.activeModes.map((m) => m.code).join(", ")
      : diagForPrefill?.watchModes?.map((m) => m.code).join(", ") || "Anomaly";
    const actionHint = diagForPrefill?.recommendedPart || "Inspect affected subsystem";

    setMaintForm({
      maintenance_type: "Corrective",
      status: "Completed",
      description: `[${modeCodes}] ${actionHint} — Health ${faultAlert.healthScore}/100`,
    });
    if (maintPanelRef.current) {
      maintPanelRef.current.scrollIntoView({ behavior: "smooth" });
    }
  };

  const handleDismissAlert = () => {
    if (faultAlert) {
      dismissedStageRef.current[faultAlert.machineCode] = faultAlert.severity;
    }
    setFaultAlert(null);
  };

  const handleExportCSV = () => {
    if (!selectedCode || readingHistory.length === 0) return;
    const headers = [
      "Reading_No",
      "Machine_Code",
      "Status",
      "Air_Temp_C",
      "Process_Temp_C",
      "Temp_Diff_C",
      "RPM",
      "Torque_Nm",
      "Tool_Wear_min",
      "Power_W",
    ];
    const rows = readingHistory.map((r, i) => [
      i + 1,
      selectedCode,
      activeMachine?.status || "Active",
      r.air_temp_c,
      r.process_temp_c,
      r.temp_diff_c,
      r.rpm,
      r.torque,
      r.tool_wear,
      r.power_w,
    ]);
    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((row) => row.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `${selectedCode}_telemetry_audit_report.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const scrollToRagCopilot = async () => {
    if (faultAlert && faultAlert.machineCode !== selectedCode) {
      const targetCode = faultAlert.machineCode;
      const targetMachine = machines.find((m) => m.machine_code === targetCode);
      setSelectedCode(targetCode);
      selectedCodeRef.current = targetCode;
      await loadMachineDetails(targetCode, false, targetMachine?.status || "Active");
    }
    if (ragPanelRef.current) {
      ragPanelRef.current.scrollIntoView({ behavior: "smooth" });
    }
  };

  const toggleNotifMenu = () => {
    setShowNotifMenu((prev) => !prev);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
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

  const unreadCount = notifications.filter((n) => !n.read).length;

  const activeDiag = latestReading
    ? analyzeIndustrialDiagnostics(latestReading, readingHistory, activeMachine?.machine_type)
    : null;
  const sensorQuality = checkSensorQuality(readingHistory);

  const downtimeSavedHrs = summary
    ? (
        summary.total_machines * 2.5 +
        summary.active_anomalies * 4.5 +
        maintenanceLogs.length * 3.0
      ).toFixed(1)
    : "0.0";
  const costSavedInr = Math.round(Number(downtimeSavedHrs) * 12500).toLocaleString("en-IN");

  const sensorChartData = readingHistory.map((r, idx) => ({
    cycle: `#${idx + 1}`,
    ProcessTemp: Number(r.process_temp_c),
    ToolWear: Number(r.tool_wear),
    TempDiff: Number(r.temp_diff_c),
  }));

  const healthChartData = [...predHistory].reverse().map((p, idx) => ({
    cycle: `#${idx + 1}`,
    HealthScore: Number(p.health_score),
    FailureRisk: Number((p.failure_probability * 100).toFixed(1)),
  }));

  const getHealthColor = (score) => {
    if (score >= 75) return "#10b981";
    if (score >= 50) return "#f59e0b";
    return "#ef4444";
  };

  const getStatusColor = (status) => {
    if (status === "Shutdown" || status === "Critical" || status === "Inactive") return "#ef4444";
    if (status === "Warning") return "#f59e0b";
    return "#94a3b8";
  };

  const getStatusLabel = (status) => {
    if (status === "Shutdown") return "Shutdown (Breakdown — Repair Required)";
    if (status === "Critical") return "Critical (Repair Pending)";
    if (status === "Warning") return "Warning (Inspect Soon)";
    return status || "Active";
  };

  const getModeColors = (status) => {
    if (status === "ACTIVE") {
      return { bg: "rgba(127, 29, 29, 0.45)", border: "#ef4444", text: "#fca5a5" };
    }
    if (status === "WATCH") {
      return { bg: "rgba(120, 53, 15, 0.45)", border: "#f59e0b", text: "#fcd34d" };
    }
    return { bg: "rgba(6, 78, 59, 0.35)", border: "#10b981", text: "#6ee7b7" };
  };

  const getQualityStyle = (status) => {
    if (status === "STUCK" || status === "SPIKE") {
      return { bg: "rgba(120, 53, 15, 0.45)", border: "#f59e0b", color: "#fcd34d" };
    }
    if (status === "VALID") {
      return { bg: "rgba(6, 78, 59, 0.35)", border: "#059669", color: "#6ee7b7" };
    }
    return { bg: "rgba(51, 65, 85, 0.45)", border: "#475569", color: "#cbd5e1" };
  };

  const qStyle = getQualityStyle(sensorQuality.status);

  return (
    <div>
      <header className="topbar">
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <Cpu color="#3b82f6" />
          <strong>AI Predictive Maintenance System</strong>
          {isShutdown && activeMachine ? (
            <span
              style={{
                fontSize: "11px",
                background: "rgba(239, 68, 68, 0.18)",
                color: "#fca5a5",
                border: "1px solid #ef4444",
                padding: "2px 10px",
                borderRadius: "999px",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
              }}
            >
              <Power size={12} /> MACHINE SHUT DOWN
            </span>
          ) : isStreaming && hasRunnableMachine ? (
            <span
              style={{
                fontSize: "11px",
                background: "rgba(16, 185, 129, 0.15)",
                color: "#34d399",
                border: "1px solid #059669",
                padding: "2px 10px",
                borderRadius: "999px",
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
              }}
            >
              <Activity size={12} /> LIVE TELEMETRY ACTIVE
            </span>
          ) : (
            <span
              style={{
                fontSize: "11px",
                background: "rgba(148, 163, 184, 0.15)",
                color: "#cbd5e1",
                border: "1px solid #475569",
                padding: "2px 10px",
                borderRadius: "999px",
              }}
            >
              {activeMachine ? "Stream Paused" : "Waiting for Machine"}
            </span>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "14px", position: "relative" }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={toggleNotifMenu}
            style={{ position: "relative", padding: "6px 10px" }}
            title="Fault & Warning Alerts"
          >
            <Bell size={16} color={unreadCount > 0 ? "#ef4444" : "#cbd5e1"} />
            {unreadCount > 0 && (
              <span
                style={{
                  position: "absolute",
                  top: "-5px",
                  right: "-5px",
                  background: "#ef4444",
                  color: "#fff",
                  fontSize: "10px",
                  fontWeight: "bold",
                  borderRadius: "999px",
                  padding: "1px 6px",
                }}
              >
                {unreadCount}
              </span>
            )}
          </button>

          {showNotifMenu && (
            <div
              style={{
                position: "absolute",
                top: "42px",
                right: "110px",
                width: "320px",
                background: "#0f172a",
                border: "1px solid #334155",
                borderRadius: "10px",
                padding: "12px",
                zIndex: 50,
                boxShadow: "0 10px 25px rgba(0,0,0,0.5)",
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                <strong style={{ fontSize: "13px" }}>Alert History</strong>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  {notifications.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setNotifications([])}
                      style={{
                        background: "none",
                        border: "none",
                        color: "#60a5fa",
                        fontSize: "11px",
                        cursor: "pointer",
                      }}
                    >
                      Clear All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowNotifMenu(false)}
                    style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer" }}
                  >
                    <X size={14} />
                  </button>
                </div>
              </div>
              {notifications.length > 0 ? (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    onClick={() => {
                      setShowNotifMenu(false);
                      handleSelectMachine(n.machineCode);
                    }}
                    style={{
                      padding: "8px",
                      background: "#1e293b",
                      borderLeft: `3px solid ${
                        n.severity === "CRITICAL" || n.severity === "SHUTDOWN"
                          ? "#ef4444"
                          : "#f59e0b"
                      }`,
                      borderRadius: "6px",
                      marginBottom: "6px",
                      fontSize: "12px",
                      cursor: "pointer",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        color:
                          n.severity === "CRITICAL" || n.severity === "SHUTDOWN"
                            ? "#fca5a5"
                            : "#fcd34d",
                      }}
                    >
                      <strong>{n.machineCode} • {n.severity}</strong>
                      <span>{n.time}</span>
                    </div>
                    <div style={{ color: "#cbd5e1", marginTop: "3px" }}>{n.message}</div>
                  </div>
                ))
              ) : (
                <p style={{ fontSize: "12px", color: "#94a3b8" }}>No alerts recorded yet.</p>
              )}
            </div>
          )}

          <span style={{ fontSize: "13px", color: "#94a3b8" }}>
            {user?.name} ({user?.role})
          </span>
          <button className="btn btn-secondary" onClick={handleLogout}>
            <LogOut size={15} /> Logout
          </button>
        </div>
      </header>

      <div className="container">
        {/* LIVE FAULT / WARNING / SHUTDOWN NOTIFICATION BANNER */}
        {faultAlert && activeMachine && (
          <div
            role="alert"
            style={{
              background:
                faultAlert.severity === "SHUTDOWN"
                  ? "linear-gradient(90deg, rgba(69,10,10,0.98), rgba(127,29,29,0.95))"
                  : faultAlert.severity === "CRITICAL"
                  ? "linear-gradient(90deg, rgba(127,29,29,0.95), rgba(153,27,27,0.9))"
                  : "linear-gradient(90deg, rgba(120,53,15,0.95), rgba(146,64,14,0.9))",
              border: `1px solid ${
                faultAlert.severity === "CRITICAL" || faultAlert.severity === "SHUTDOWN"
                  ? "#ef4444"
                  : "#f59e0b"
              }`,
              borderRadius: "10px",
              padding: "12px 16px",
              marginBottom: "16px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "12px",
              flexWrap: "wrap",
              boxShadow: "0 4px 20px rgba(0, 0, 0, 0.35)",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px", flex: "1 1 320px" }}>
              {faultAlert.severity === "SHUTDOWN" ? (
                <Power size={24} color="#fca5a5" style={{ flexShrink: 0 }} />
              ) : (
                <AlertTriangle
                  size={24}
                  color={faultAlert.severity === "CRITICAL" ? "#fca5a5" : "#fcd34d"}
                  style={{ flexShrink: 0 }}
                />
              )}
              <div>
                <div style={{ fontWeight: "bold", fontSize: "14px", color: "#fff" }}>
                  {faultAlert.severity === "SHUTDOWN"
                    ? `MACHINE SHUT DOWN: ${faultAlert.machineCode} — Breakdown Occurred (Health: ${faultAlert.healthScore}/100)`
                    : `${faultAlert.severity} ALERT: Machine ${faultAlert.machineCode} — ${faultAlert.riskLevel} Risk (Health: ${faultAlert.healthScore}/100)`}
                </div>
                <div
                  style={{
                    fontSize: "13px",
                    color:
                      faultAlert.severity === "CRITICAL" || faultAlert.severity === "SHUTDOWN"
                        ? "#fecaca"
                        : "#fde68a",
                    marginTop: "2px",
                  }}
                >
                  {faultAlert.message}
                </div>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: "12px", padding: "6px 12px" }}
                onClick={handlePrefillMaintenanceFromAlert}
              >
                <Wrench size={13} /> Prefill Log
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ fontSize: "12px", padding: "6px 12px" }}
                onClick={scrollToRagCopilot}
              >
                View RAG Repair Steps
              </button>
              {faultAlert.severity !== "SHUTDOWN" && (
                <button
                  type="button"
                  onClick={handleDismissAlert}
                  style={{ background: "none", border: "none", color: "#fff", cursor: "pointer" }}
                  title="Dismiss alert"
                >
                  <X size={18} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* GREEN RECOVERY NOTIFICATION */}
        {recoveryNotice && activeMachine && (
          <div
            style={{
              background: "rgba(6, 78, 59, 0.85)",
              border: "1px solid #10b981",
              borderRadius: "8px",
              padding: "10px 14px",
              marginBottom: "14px",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "13px",
              color: "#a7f3d0",
            }}
          >
            <CheckCircle2 size={16} color="#34d399" /> {recoveryNotice}
          </div>
        )}

        {/* INLINE ACTION / GUARD NOTICE */}
        {actionNotice && (
          <div
            style={{
              background: "rgba(120, 53, 15, 0.55)",
              border: "1px solid #f59e0b",
              borderRadius: "8px",
              padding: "9px 14px",
              marginBottom: "14px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "8px",
              fontSize: "13px",
              color: "#fde68a",
            }}
          >
            <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <AlertCircle size={15} color="#fbbf24" /> {actionNotice}
            </span>
            <button
              type="button"
              onClick={() => setActionNotice("")}
              style={{ background: "none", border: "none", color: "#fde68a", cursor: "pointer" }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {summary && machines.length > 0 && (
          <div className="kpi-grid">
            <div className="kpi-card"><span>Total Machines</span><h3>{summary.total_machines}</h3></div>
            <div className="kpi-card"><span>Healthy</span><h3 style={{ color: "#10b981" }}>{summary.healthy_machines}</h3></div>
            <div className="kpi-card"><span>Warning</span><h3 style={{ color: "#f59e0b" }}>{summary.warning_machines}</h3></div>
            <div className="kpi-card"><span>Critical</span><h3 style={{ color: "#ef4444" }}>{summary.critical_machines}</h3></div>
            <div className="kpi-card"><span>Active Anomalies</span><h3 style={{ color: "#f87171" }}>{summary.active_anomalies}</h3></div>
            <div className="kpi-card" style={{ borderColor: "#1d4ed8" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "4px", color: "#60a5fa" }}>
                <TrendingUp size={13} /> Downtime Saved
              </span>
              <h3 style={{ color: "#38bdf8" }}>{downtimeSavedHrs} hrs</h3>
            </div>
            <div className="kpi-card" style={{ borderColor: "#047857" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "4px", color: "#34d399" }}>
                <TrendingUp size={13} /> Est. Cost Saved
              </span>
              <h3 style={{ color: "#10b981" }}>₹{costSavedInr}</h3>
            </div>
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
                      placeholder="Code (e.g. M001)"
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

              {machines.length === 0 && !showAddMachine && (
                <p style={{ fontSize: "12px", color: "#94a3b8", lineHeight: "1.5" }}>
                  No machines registered yet. Click <strong>Add</strong> above to register your first machine.
                </p>
              )}

              {machines.map((m) => {
                const isFaultCard = m.status === "Critical" || m.status === "Shutdown";
                const isWarnCard = m.status === "Warning";
                return (
                  <div
                    key={m.id}
                    className={`machine-item ${m.machine_code === selectedCode ? "active" : ""}`}
                    onClick={() => handleSelectMachine(m.machine_code)}
                    style={
                      isFaultCard
                        ? { borderColor: "#ef4444" }
                        : isWarnCard
                        ? { borderColor: "#f59e0b" }
                        : undefined
                    }
                  >
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <strong>{m.machine_code}</strong>
                      <span style={{ fontSize: "12px", color: "#94a3b8" }}>Type {m.machine_type}</span>
                    </div>
                    <div style={{ fontSize: "13px", marginTop: "4px" }}>{m.name}</div>
                    <div style={{ fontSize: "12px", color: "#64748b", marginTop: "2px" }}>
                      {m.location} •{" "}
                      <span
                        style={{
                          color: getStatusColor(m.status),
                          fontWeight: m.status !== "Active" ? "bold" : "normal",
                        }}
                      >
                        {m.status}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {activeMachine && predHistory.length > 0 && (
              <div className="panel">
                <div className="panel-header">
                  <strong style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <History size={16} color="#3b82f6" /> Recent Health Logs
                  </strong>
                </div>
                {predHistory.slice(0, 5).map((p) => (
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
                    <strong style={{ color: getHealthColor(p.health_score) }}>
                      {p.health_score}/100
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* RIGHT MAIN WORKSPACE */}
          <div>
            {activeMachine ? (
              <>
                {/* 1. TELEMETRY & ML HEALTH PANEL */}
                <div className="panel">
                  <div className="panel-header" style={{ alignItems: "flex-start" }}>
                    <div>
                      <h3>{activeMachine.name} ({activeMachine.machine_code})</h3>
                      <small style={{ color: "#94a3b8" }}>
                        {activeMachine.location} • Status:{" "}
                        <strong style={{ color: getStatusColor(activeMachine.status) }}>
                          {getStatusLabel(activeMachine.status)}
                        </strong>
                      </small>
                    </div>
                    <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
                      <button
                        type="button"
                        className={`btn ${isStreaming && hasRunnableMachine ? "btn-primary" : "btn-secondary"}`}
                        style={{ padding: "6px 10px", fontSize: "12px" }}
                        disabled={!hasRunnableMachine}
                        onClick={() => setIsStreaming((prev) => !prev)}
                      >
                        <Activity size={13} /> {isStreaming && hasRunnableMachine ? "Live Stream: ON" : "Live Stream: OFF"}
                      </button>
                      <select
                        value={streamIntervalMs}
                        onChange={(e) => setStreamIntervalMs(Number(e.target.value))}
                        title="Live Stream Speed (all active machines)"
                        style={{ width: "auto", padding: "5px 8px", fontSize: "12px" }}
                      >
                        <option value={5000}>Slow (5s)</option>
                        <option value={3000}>Normal (3s)</option>
                        <option value={1000}>Fast (1s)</option>
                      </select>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: "6px 10px", fontSize: "12px" }}
                        disabled={loadingSim || isShutdown}
                        onClick={() => handleSimulate("auto", 1)}
                        title="Advance selected machine by 1 lifecycle cycle"
                      >
                        <FastForward size={13} /> +1 Cycle
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        style={{ padding: "6px 10px", fontSize: "12px" }}
                        disabled={loadingSim || isShutdown}
                        onClick={() => handleSimulate("auto", 5)}
                        title="Fast-forward selected machine by 5 lifecycle cycles"
                      >
                        <FastForward size={13} /> +5 Cycles
                      </button>
                      <button
                        className="btn btn-success"
                        style={{ padding: "6px 10px", fontSize: "12px" }}
                        disabled={loadingSim || isShutdown}
                        onClick={() => handleSimulate("normal")}
                        title="Only allowed when Active"
                      >
                        <Play size={13} /> Simulate Normal
                      </button>
                      <button
                        className="btn"
                        style={{ backgroundColor: "#d97706", color: "#fff", padding: "6px 10px", fontSize: "12px" }}
                        disabled={loadingSim || isShutdown}
                        onClick={() => handleSimulate("warning")}
                      >
                        <AlertCircle size={13} /> Simulate Warning
                      </button>
                      <button
                        className="btn btn-danger"
                        style={{ padding: "6px 10px", fontSize: "12px" }}
                        disabled={loadingSim || isShutdown}
                        onClick={() => handleSimulate("faulty")}
                      >
                        <AlertTriangle size={13} /> Simulate Faulty
                      </button>
                      {readingHistory.length > 0 && (
                        <button
                          className="btn btn-secondary"
                          style={{ padding: "6px 10px", fontSize: "12px" }}
                          onClick={handleExportCSV}
                          title="Download Telemetry CSV"
                        >
                          <Download size={13} /> Export CSV
                        </button>
                      )}
                    </div>
                  </div>

                  {latestPrediction ? (
                    <div
                      style={{
                        marginTop: "14px",
                        padding: "14px",
                        background: "#0f172a",
                        borderRadius: "8px",
                        border: `1px solid ${
                          isShutdown || latestPrediction.health_score < 50
                            ? "#ef4444"
                            : latestPrediction.health_score < 75
                            ? "#f59e0b"
                            : "#334155"
                        }`,
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                        <div>
                          <small style={{ color: "#94a3b8" }}>Machine Health Score</small>
                          <h2
                            style={{
                              fontSize: "30px",
                              color: isShutdown ? "#ef4444" : getHealthColor(latestPrediction.health_score),
                            }}
                          >
                            {latestPrediction.health_score} / 100 (
                            {isShutdown ? "Shut Down" : latestPrediction.condition})
                          </h2>
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ display: "flex", gap: "8px", justifyContent: "flex-end", flexWrap: "wrap" }}>
                            <span
                              title={sensorQuality.detail}
                              style={{
                                padding: "4px 10px",
                                borderRadius: "999px",
                                fontSize: "11px",
                                fontWeight: "bold",
                                background: qStyle.bg,
                                border: `1px solid ${qStyle.border}`,
                                color: qStyle.color,
                              }}
                            >
                              Signal: {sensorQuality.label}
                            </span>
                            <span
                              className={`badge badge-${
                                isShutdown ? "high" : (latestPrediction.risk_level || "low").toLowerCase()
                              }`}
                              style={
                                isShutdown
                                  ? {
                                      background: "rgba(239, 68, 68, 0.2)",
                                      color: "#fca5a5",
                                      border: "1px solid #ef4444",
                                    }
                                  : undefined
                              }
                            >
                              RISK: {isShutdown ? "SHUTDOWN" : latestPrediction.risk_level}
                            </span>
                          </div>
                          <div style={{ fontSize: "13px", marginTop: "6px", color: "#cbd5e1" }}>
                            Failure Prob: {(Number(latestPrediction.failure_probability ?? 0) * 100).toFixed(0)}% | Anomaly:{" "}
                            {latestPrediction.is_anomaly ? "YES" : "NO"}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p style={{ color: "#94a3b8", marginTop: "12px" }}>
                      Initializing live telemetry stream for {activeMachine.machine_code}...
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

                  {/* RUL TOOL MARGIN + MULTI-CLASS FAILURE MODE DIAGNOSTICS */}
                  {activeDiag && (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                        gap: "12px",
                        marginTop: "14px",
                      }}
                    >
                      {/* Tool Life / RUL Margin Card */}
                      <div
                        style={{
                          padding: "12px",
                          background: "#0f172a",
                          borderRadius: "8px",
                          border: "1px solid #334155",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "space-between",
                        }}
                      >
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "12px", color: "#94a3b8" }}>
                            <Clock size={14} color="#38bdf8" /> Est. Remaining Useful Life (Tool)
                          </div>
                          <div
                            style={{
                              fontSize: "24px",
                              fontWeight: "bold",
                              marginTop: "6px",
                              color:
                                isShutdown || activeDiag.remainingWearMin === 0
                                  ? "#ef4444"
                                  : activeDiag.remainingWearMin <= 55
                                  ? "#f59e0b"
                                  : "#10b981",
                            }}
                          >
                            {isShutdown
                              ? "0 min (Shut Down)"
                              : activeDiag.remainingWearMin === 0
                              ? `0 min (Shutdown in ~${activeDiag.shutdownCyclesLeft}c)`
                              : `~${activeDiag.remainingWearMin} min (~${activeDiag.estCyclesLeft} cycles)`}
                          </div>
                          <div
                            style={{
                              marginTop: "8px",
                              height: "8px",
                              background: "#1e293b",
                              borderRadius: "999px",
                              overflow: "hidden",
                            }}
                          >
                            <div
                              style={{
                                width: `${activeDiag.wearPct}%`,
                                height: "100%",
                                background:
                                  isShutdown || activeDiag.wearPct >= 95
                                    ? "#ef4444"
                                    : activeDiag.wearPct >= 72
                                    ? "#f59e0b"
                                    : "#10b981",
                              }}
                            />
                          </div>
                          <small style={{ color: "#64748b", display: "block", marginTop: "6px" }}>
                            Tool wear limit: 200 min ({activeDiag.wearPct}% used • ~{activeDiag.wearRate} min/cycle • auto-shutdown at {SHUTDOWN_WEAR_LIMIT} min)
                          </small>
                        </div>
                        <div
                          style={{
                            marginTop: "10px",
                            padding: "6px 8px",
                            background: "#1e293b",
                            borderRadius: "6px",
                            fontSize: "11px",
                            color: "#cbd5e1",
                          }}
                        >
                          <strong style={{ color: "#60a5fa" }}>Action / Spare:</strong>{" "}
                          {activeDiag.recommendedPart}
                        </div>
                      </div>

                      {/* Failure Modes Grid */}
                      <div
                        style={{
                          padding: "12px",
                          background: "#0f172a",
                          borderRadius: "8px",
                          border: "1px solid #334155",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "8px",
                            flexWrap: "wrap",
                            marginBottom: "8px",
                          }}
                        >
                          <span style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "13px", fontWeight: "bold" }}>
                            <Gauge size={15} color="#f59e0b" /> Failure Mode Diagnostics
                          </span>
                          <span style={{ fontSize: "11px", color: "#94a3b8" }}>
                            OSF Limit (Type {(activeMachine.machine_type || "M").toUpperCase()}):{" "}
                            {activeDiag.overstrainLimit.toLocaleString("en-IN")}
                          </span>
                        </div>
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                            gap: "8px",
                          }}
                        >
                          {activeDiag.modes.map((m) => {
                            const c = getModeColors(m.status);
                            return (
                              <div
                                key={m.code}
                                style={{
                                  padding: "8px 10px",
                                  borderRadius: "6px",
                                  background: c.bg,
                                  border: `1px solid ${c.border}`,
                                }}
                              >
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                                  <strong style={{ fontSize: "12px", color: "#fff" }}>
                                    {m.code}
                                  </strong>
                                  <span style={{ fontSize: "10px", fontWeight: "bold", color: c.text }}>
                                    {m.status}
                                  </span>
                                </div>
                                <div style={{ fontSize: "11px", color: "#e2e8f0", marginTop: "2px" }}>
                                  {m.label}
                                </div>
                                <div style={{ fontSize: "10px", color: "#cbd5e1", marginTop: "2px" }}>
                                  {m.metric}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* REAL-TIME CONDITION & TELEMETRY TREND CHART */}
                  {sensorChartData.length > 0 && (
                    <div
                      style={{
                        marginTop: "18px",
                        padding: "14px",
                        background: "#0f172a",
                        borderRadius: "8px",
                        border: "1px solid #334155",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: "12px",
                        }}
                      >
                        <strong style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "14px" }}>
                          <Activity size={16} color="#3b82f6" /> Live Machine Condition Trend
                        </strong>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            type="button"
                            className={`btn ${chartTab === "health" ? "btn-primary" : "btn-secondary"}`}
                            style={{ padding: "4px 10px", fontSize: "12px" }}
                            onClick={() => setChartTab("health")}
                          >
                            Health vs Risk
                          </button>
                          <button
                            type="button"
                            className={`btn ${chartTab === "sensors" ? "btn-primary" : "btn-secondary"}`}
                            style={{ padding: "4px 10px", fontSize: "12px" }}
                            onClick={() => setChartTab("sensors")}
                          >
                            Sensor Drift
                          </button>
                        </div>
                      </div>

                      <div style={{ width: "100%", height: 220 }}>
                        <ResponsiveContainer>
                          {chartTab === "health" ? (
                            <LineChart data={healthChartData}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                              <XAxis dataKey="cycle" stroke="#94a3b8" fontSize={12} />
                              <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={12} />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: "#0f172a",
                                  borderColor: "#334155",
                                  borderRadius: "8px",
                                }}
                                labelStyle={{ color: "#93c5fd", fontWeight: 600 }}
                                itemStyle={{ color: "#f8fafc" }}
                              />
                              <Legend />
                              <ReferenceLine
                                y={75}
                                stroke="#f59e0b"
                                strokeDasharray="4 4"
                                label={{ value: "Warning (75)", fill: "#f59e0b", fontSize: 11 }}
                              />
                              <ReferenceLine
                                y={50}
                                stroke="#ef4444"
                                strokeDasharray="4 4"
                                label={{ value: "Critical (50)", fill: "#ef4444", fontSize: 11 }}
                              />
                              <Line
                                type="monotone"
                                dataKey="HealthScore"
                                name="Health Score (%)"
                                stroke="#10b981"
                                strokeWidth={2.5}
                                dot={{ r: 4 }}
                              />
                              <Line
                                type="monotone"
                                dataKey="FailureRisk"
                                name="Failure Risk (%)"
                                stroke="#ef4444"
                                strokeWidth={2}
                                dot={{ r: 3 }}
                              />
                            </LineChart>
                          ) : (
                            <LineChart data={sensorChartData}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                              <XAxis dataKey="cycle" stroke="#94a3b8" fontSize={12} />
                              <YAxis stroke="#94a3b8" fontSize={12} />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: "#0f172a",
                                  borderColor: "#334155",
                                  borderRadius: "8px",
                                }}
                                labelStyle={{ color: "#93c5fd", fontWeight: 600 }}
                                itemStyle={{ color: "#f8fafc" }}
                              />
                              <Legend />
                              <ReferenceLine
                                y={200}
                                stroke="#ef4444"
                                strokeDasharray="4 4"
                                label={{ value: "Tool Wear Limit (200)", fill: "#ef4444", fontSize: 11 }}
                              />
                              <Line
                                type="monotone"
                                dataKey="ToolWear"
                                name="Tool Wear (min)"
                                stroke="#f59e0b"
                                strokeWidth={2}
                                dot={{ r: 3 }}
                              />
                              <Line
                                type="monotone"
                                dataKey="ProcessTemp"
                                name="Process Temp (°C)"
                                stroke="#38bdf8"
                                strokeWidth={2}
                                dot={{ r: 3 }}
                              />
                              <Line
                                type="monotone"
                                dataKey="TempDiff"
                                name="Temp Diff ΔT (°C)"
                                stroke="#a78bfa"
                                strokeWidth={2}
                                dot={{ r: 3 }}
                              />
                            </LineChart>
                          )}
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}

                  {/* EXPLAINABLE SENSOR STRESS ATTRIBUTION CHART */}
                  {activeDiag && (
                    <div
                      style={{
                        marginTop: "14px",
                        padding: "14px",
                        background: "#0f172a",
                        borderRadius: "8px",
                        border: "1px solid #334155",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap", marginBottom: "8px" }}>
                        <strong style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "14px" }}>
                          <BarChart3 size={16} color="#a78bfa" /> Root-Cause Sensor Stress Attribution (%)
                        </strong>
                        <small style={{ color: "#94a3b8" }}>Limit utilization (threshold-based)</small>
                      </div>
                      <div style={{ width: "100%", height: 185 }}>
                        <ResponsiveContainer>
                          <BarChart
                            data={activeDiag.stressData}
                            layout="vertical"
                            margin={{ top: 4, right: 24, left: 20, bottom: 4 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                            <XAxis type="number" domain={[0, 100]} stroke="#94a3b8" fontSize={11} />
                            <YAxis type="category" dataKey="factor" stroke="#cbd5e1" fontSize={12} width={110} />
                            <Tooltip
                              cursor={{ fill: "rgba(59, 130, 246, 0.12)" }}
                              contentStyle={{
                                backgroundColor: "#0f172a",
                                borderColor: "#334155",
                                borderRadius: "8px",
                              }}
                              labelStyle={{ color: "#93c5fd", fontWeight: 600 }}
                              itemStyle={{ color: "#f8fafc" }}
                              formatter={(val, _name, props) => [
                                `${val}% of limit (~${props?.payload?.share ?? 0}% share)`,
                                "Stress Level",
                              ]}
                            />
                            <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                              {activeDiag.stressData.map((entry, idx) => (
                                <Cell
                                  key={idx}
                                  fill={
                                    entry.value >= 80
                                      ? "#ef4444"
                                      : entry.value >= 55
                                      ? "#f59e0b"
                                      : "#10b981"
                                  }
                                />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                </div>

                {/* 2. AI RAG DIAGNOSIS & SOP COPILOT PANEL */}
                <div className="panel" ref={ragPanelRef}>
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
                      Waiting for telemetry reading to generate automated SOP-backed diagnosis...
                    </p>
                  )}
                </div>

                {/* 3. HUMAN-IN-THE-LOOP MAINTENANCE LOG PANEL */}
                <div className="panel" ref={maintPanelRef}>
                  <div className="panel-header">
                    <strong style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "16px" }}>
                      <Wrench size={18} color="#10b981" /> Technician Maintenance Log
                    </strong>
                    {(activeMachine.status === "Warning" ||
                      activeMachine.status === "Critical" ||
                      isShutdown) && (
                      <small style={{ color: "#fcd34d" }}>
                        Log status <strong>Completed</strong> to repair & restore {activeMachine.machine_code}
                      </small>
                    )}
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
                      <CheckCircle2 size={14} /> {savingMaint ? "Saving..." : "Log"}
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
                        <span
                          className={`badge ${
                            log.status === "In Progress" ? "badge-medium" : "badge-low"
                          }`}
                        >
                          {log.status}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p style={{ fontSize: "13px", color: "#94a3b8" }}>No maintenance records logged yet for {activeMachine.machine_code}.</p>
                  )}
                </div>
              </>
            ) : (
              <div className="panel" style={{ textAlign: "center", padding: "56px 24px" }}>
                <Cpu size={40} color="#3b82f6" style={{ marginBottom: "12px" }} />
                <h3 style={{ marginBottom: "8px" }}>No Machines Added Yet</h3>
                <p style={{ fontSize: "13px", color: "#94a3b8", marginBottom: "18px", maxWidth: "460px", marginInline: "auto", lineHeight: "1.6" }}>
                  Apni pehli machine add karein — uske baad hi live telemetry stream, health score,
                  RUL margin, failure mode diagnostics aur RAG Copilot start honge.
                </p>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setShowAddMachine(true)}
                >
                  <Plus size={15} /> Add Your First Machine
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}