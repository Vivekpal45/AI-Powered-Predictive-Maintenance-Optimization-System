import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional
import urllib.request
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

DOCS_DIR = Path(__file__).resolve().parents[3] / "docs"


class MaintenanceRAGService:
    def __init__(self, docs_dir: Path = DOCS_DIR):
        self.docs_dir = docs_dir
        self.chunks: List[Dict[str, str]] = []
        self.vectorizer: Optional[TfidfVectorizer] = None
        self.doc_vectors = None
        self.reload_knowledge_base()

    def reload_knowledge_base(self) -> int:
        self.chunks = []
        if not self.docs_dir.exists():
            return 0

        for file_path in sorted(self.docs_dir.glob("*.md")):
            text = file_path.read_text(encoding="utf-8")
            sections = text.split("\n## ")
            doc_title = sections[0].strip().lstrip("# ").splitlines()[0] if sections else file_path.name

            for sec in sections[1:]:
                lines = sec.strip().splitlines()
                sec_title = lines[0].strip()
                body = "\n".join(lines[1:]).strip()
                if body:
                    self.chunks.append(
                        {
                            "source_file": file_path.name,
                            "document": doc_title,
                            "section": sec_title,
                            "content": body,
                        }
                    )

        if self.chunks:
            corpus = [f"{c['document']} {c['section']} {c['content']}" for c in self.chunks]
            self.vectorizer = TfidfVectorizer(stop_words="english", ngram_range=(1, 2))
            self.doc_vectors = self.vectorizer.fit_transform(corpus)

        return len(self.chunks)

    def retrieve(self, query: str, top_k: int = 3) -> List[Dict[str, Any]]:
        if not self.chunks or self.vectorizer is None or self.doc_vectors is None:
            return []

        q_vec = self.vectorizer.transform([query])
        scores = cosine_similarity(q_vec, self.doc_vectors).flatten()
        top_indices = np.argsort(scores)[::-1][:top_k]

        results = []
        for idx in top_indices:
            results.append(
                {
                    "source_file": self.chunks[idx]["source_file"],
                    "section": self.chunks[idx]["section"],
                    "relevance_score": round(float(scores[idx]), 3),
                    "excerpt": self.chunks[idx]["content"],
                }
            )
        return results

    def _build_sensor_query(self, reading: dict, prediction: dict) -> str:
        signals = ["machine maintenance troubleshooting"]
        if reading["tool_wear"] >= 180:
            signals.append("tool wear threshold replacement fracture TWF")
        if reading["torque"] >= 55 or (reading["torque"] >= 50 and reading["tool_wear"] >= 180):
            signals.append("overstrain high torque bearing lubrication alignment OSF")
        if reading["temp_diff_c"] < 8.6 and reading["rpm"] < 1380:
            signals.append("heat dissipation failure low temp diff low rpm cooling fan HDF")
        if reading["process_temp_c"] >= 42:
            signals.append("high process temperature cooling airflow chiller")
        if reading["power_w"] >= 8500 or reading["power_w"] <= 3500:
            signals.append("mechanical power envelope VFD overload PWF")
        if prediction["is_anomaly"]:
            signals.append("anomaly critical inspection LOTO")
        return " ".join(signals)

    def _call_gemini_if_configured(self, prompt: str) -> Optional[str]:
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            return None

        url = (
            "https://generativelanguage.googleapis.com/v1beta/models/"
            f"gemini-2.5-flash:generateContent?key={api_key}"
        )
        payload = json.dumps({"contents": [{"parts": [{"text": prompt}]}]}).encode("utf-8")
        req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return data["candidates"][0]["content"]["parts"][0]["text"]
        except Exception:
            return None

    def generate_diagnosis(
        self,
        machine_code: str,
        machine_name: str,
        reading: dict,
        prediction: dict,
        user_question: Optional[str] = None,
    ) -> Dict[str, Any]:
        query = user_question if user_question else self._build_sensor_query(reading, prediction)
        retrieved_docs = self.retrieve(query, top_k=3)

        context_text = "\n\n".join(
            [f"[{d['source_file']} - {d['section']}]\n{d['excerpt']}" for d in retrieved_docs]
        )

        # Identify specific engineering triggers from sensor values
        detected_issues = []
        recommended_actions = []

        if reading["tool_wear"] >= 200:
            detected_issues.append(
                f"Critical Tool Wear ({reading['tool_wear']} min > 200 min limit) — High Tool Wear Failure (TWF) risk."
            )
            recommended_actions.append(
                "Halt machine using LOTO, replace cutting tool insert immediately, and reset wear counter."
            )
        elif reading["tool_wear"] >= 180:
            detected_issues.append(f"Elevated Tool Wear ({reading['tool_wear']} min) approaching 200 min limit.")
            recommended_actions.append("Schedule cutting tool inspection and replacement before next shift.")

        if reading["torque"] >= 55:
            detected_issues.append(
                f"Excessive Torque Load ({reading['torque']} Nm at {reading['rpm']} RPM) — Overstrain (OSF) risk."
            )
            recommended_actions.append(
                "Reduce feed rate by 15%, inspect drive belt tension, and check bearing/gearbox lubrication."
            )

        if reading["temp_diff_c"] < 8.6 and reading["rpm"] < 1380:
            detected_issues.append(
                f"Low Thermal Dissipation Gradient (ΔT = {reading['temp_diff_c']} °C < 8.6 °C at {reading['rpm']} RPM) — Heat Dissipation Failure (HDF) risk."
            )
            recommended_actions.append(
                "Clean cooling fins/air filters, verify cooling fan & coolant flow (>= 12 L/min), and run cooldown cycle."
            )

        if reading["power_w"] >= 8500:
            detected_issues.append(
                f"Near-Upper Mechanical Power Limit ({reading['power_w']} W vs 9000 W max) — Power Overload (PWF) risk."
            )
            recommended_actions.append("Inspect VFD current draw, phase balance, and thermal overload relay.")

        if not detected_issues:
            detected_issues.append("All sensor parameters are within normal operating tolerances.")
            recommended_actions.append("Continue routine condition monitoring; no immediate intervention required.")

        # Optional LLM synthesis if GEMINI_API_KEY is set in .env
        llm_prompt = (
            f"You are an industrial predictive maintenance engineer. Analyze machine {machine_code} ({machine_name}).\n"
            f"Telemetry: {json.dumps(reading)}\n"
            f"ML Prediction: {json.dumps(prediction)}\n"
            f"User Question: {user_question or 'Provide root-cause diagnosis and maintenance plan.'}\n\n"
            f"SOP Context:\n{context_text}\n\n"
            "Give a concise, structured technical explanation citing the SOP filenames."
        )
        llm_summary = self._call_gemini_if_configured(llm_prompt)

        if not llm_summary:
            llm_summary = (
                f"Machine {machine_code} ({machine_name}) is in '{prediction['condition']}' condition "
                f"(Health Score: {prediction['health_score']}/100, Risk: {prediction['risk_level']}). "
                f"Primary findings: {' '.join(detected_issues)}"
            )

        return {
            "machine_code": machine_code,
            "machine_name": machine_name,
            "health_score": prediction["health_score"],
            "risk_level": prediction["risk_level"],
            "condition": prediction["condition"],
            "ai_explanation": llm_summary,
            "root_causes": detected_issues,
            "recommended_actions": recommended_actions,
            "safety_notice": "Follow Lockout/Tagout (LOTO) and verify zero energy state before mechanical or electrical inspection.",
            "cited_sops": retrieved_docs,
        }


rag_service = MaintenanceRAGService()