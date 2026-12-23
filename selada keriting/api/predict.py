
import json
import sys
from pathlib import Path
from http.server import BaseHTTPRequestHandler

# ============================================================
# LOKASI PROJECT
# ============================================================

PROJECT_DIR = Path(__file__).resolve().parent.parent

if str(PROJECT_DIR) not in sys.path:
    sys.path.insert(0, str(PROJECT_DIR))


# ============================================================
# HANDLER API VERCEL
# ============================================================

class handler(BaseHTTPRequestHandler):

    def send_json(self, status_code, data):

        body = json.dumps(
            data,
            ensure_ascii=False
        ).encode("utf-8")

        self.send_response(status_code)

        self.send_header(
            "Content-Type",
            "application/json; charset=utf-8"
        )

        self.send_header(
            "Access-Control-Allow-Origin",
            "*"
        )

        self.send_header(
            "Access-Control-Allow-Methods",
            "GET, POST, OPTIONS"
        )

        self.send_header(
            "Access-Control-Allow-Headers",
            "Content-Type"
        )

        self.send_header(
            "Content-Length",
            str(len(body))
        )

        self.end_headers()

        self.wfile.write(body)

    # --------------------------------------------------------
    # GET /api/predict
    # --------------------------------------------------------

    def do_GET(self):

        self.send_json(
            200,
            {
                "status": "ok",
                "service": "Smart Farming LSTM API",
                "endpoint": "/api/predict",
                "method": "POST"
            }
        )

    # --------------------------------------------------------
    # OPTIONS - CORS
    # --------------------------------------------------------

    def do_OPTIONS(self):

        self.send_json(
            200,
            {
                "status": "ok"
            }
        )

    # --------------------------------------------------------
    # POST /api/predict
    # --------------------------------------------------------

    def do_POST(self):

        try:

            # Import fungsi prediksi
            from lstm.predict_lstm import run_prediction

            # Jalankan prediksi LSTM
            result = run_prediction()

            self.send_json(
                200,
                {
                    "status": "success",
                    "message": "Prediksi LSTM berhasil.",
                    "horizon": result.get("horizon", 12),
                    "forecastDays": result.get("forecastDays", 4),
                    "updatedAt": result.get("updatedAt"),
                    "forecast": result.get("forecast", [])
                }
            )

        except Exception as error:

            print(
                "LSTM API ERROR:",
                str(error)
            )

            self.send_json(
                500,
                {
                    "status": "error",
                    "message": "Prediksi LSTM gagal.",
                    "error": str(error)
                }
            )
