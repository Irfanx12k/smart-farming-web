"""
API lokal untuk menjalankan prediksi LSTM dari halaman lstm.html.
Jalankan dari folder utama project:
    python lstm/api_lstm.py
Endpoint:
    POST http://127.0.0.1:5001/predict
"""
from pathlib import Path
import subprocess
import sys
from flask import Flask, jsonify, request
from flask_cors import CORS

PROJECT_DIR = Path(__file__).resolve().parent.parent
SCRIPT = PROJECT_DIR / "lstm" / "predict_lstm.py"

app = Flask(__name__)
CORS(app)

@app.get("/health")
def health():
    return jsonify({"status": "ok", "service": "Smart Farming LSTM API"})

@app.post("/predict")
def predict():
    try:
        completed = subprocess.run(
            [sys.executable, str(SCRIPT)],
            cwd=str(PROJECT_DIR),
            capture_output=True,
            text=True,
            timeout=180
        )
        if completed.returncode != 0:
            detail = (completed.stderr or completed.stdout or "Proses prediksi gagal.")[-3500:]
            return jsonify({"error": detail}), 500

        import requests
        url = "https://selada-a9428-default-rtdb.asia-southeast1.firebasedatabase.app/lstm/latest.json"
        response = requests.get(url, timeout=30)
        response.raise_for_status()
        result = response.json() or {}
        return jsonify({
            "status": "success",
            "horizon": result.get("horizon", 12),
            "forecastDays": result.get("forecastDays", 4),
            "updatedAt": result.get("updatedAt"),
            "forecast": result.get("forecast", [])
        })
    except subprocess.TimeoutExpired:
        return jsonify({"error": "Prediksi melebihi batas waktu 180 detik."}), 504
    except Exception as exc:
        return jsonify({"error": str(exc)}), 500

if __name__ == "__main__":
    print("Smart Farming LSTM API berjalan di http://127.0.0.1:5001")
    app.run(host="127.0.0.1", port=5001, debug=False)
