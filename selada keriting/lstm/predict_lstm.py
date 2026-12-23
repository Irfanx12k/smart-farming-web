import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import requests
import tensorflow as tf


# ============================================================
# FIREBASE
# ============================================================

DATABASE_URL = (
    "https://selada-a9428-default-rtdb.asia-southeast1.firebasedatabase.app"
)

HISTORY_URL = DATABASE_URL + "/history.json"
LSTM_URL = DATABASE_URL + "/lstm/latest.json"


# ============================================================
# KONFIGURASI MODEL
# ============================================================

LOOKBACK = 21
OBSERVATIONS_PER_DAY = 3

BASE_DIR = Path(__file__).resolve().parent.parent

MODEL_PATH = BASE_DIR / "lstm_model.keras"
X_SCALER_PATH = BASE_DIR / "lstm_x_scaler.pkl"
Y_SCALER_PATH = BASE_DIR / "lstm_y_scaler.pkl"
META_PATH = BASE_DIR / "lstm_metadata.json"


# ============================================================
# AMBIL DATA FIREBASE
# ============================================================

def get_json(url):
    response = requests.get(url, timeout=30)
    response.raise_for_status()
    return response.json()


# ============================================================
# MAIN
# ============================================================

def main():

    print("=" * 70)
    print("LSTM - PREDIKSI MENGGUNAKAN DATA SENSOR REAL FIREBASE")
    print("=" * 70)

    # --------------------------------------------------------
    # Cek file model
    # --------------------------------------------------------

    required_files = [
        MODEL_PATH,
        X_SCALER_PATH,
        Y_SCALER_PATH,
        META_PATH
    ]

    for path in required_files:
        if not Path(path).exists():
            raise RuntimeError(
                f"File {path} belum ada. "
                f"Jalankan training terlebih dahulu."
            )

    # --------------------------------------------------------
    # Ambil history Firebase
    # --------------------------------------------------------

    print("\nMengambil data dari:")
    print(HISTORY_URL)

    history_data = get_json(HISTORY_URL) or {}

    if not history_data:
        raise RuntimeError(
            "Firebase /history kosong."
        )

    if not isinstance(history_data, dict):
        raise RuntimeError(
            "Format Firebase /history tidak sesuai."
        )

    # --------------------------------------------------------
    # Ubah Firebase menjadi dataframe
    # --------------------------------------------------------

    rows = []

    for key, value in history_data.items():

        if not isinstance(value, dict):
            continue

        rows.append({
            "id": key,
            "timestamp": value.get("timestamp"),
            "soil": value.get("soil"),
            "temperature": value.get("temperature"),
            "humidity": value.get("humidity")
        })

    df = pd.DataFrame(rows)

    if df.empty:
        raise RuntimeError(
            "Tidak ditemukan data sensor di Firebase /history."
        )

    # --------------------------------------------------------
    # Konversi tipe data
    # --------------------------------------------------------

    df["timestamp"] = pd.to_datetime(
        df["timestamp"],
        errors="coerce"
    )

    df["soil"] = pd.to_numeric(
        df["soil"],
        errors="coerce"
    )

    df["temperature"] = pd.to_numeric(
        df["temperature"],
        errors="coerce"
    )

    df["humidity"] = pd.to_numeric(
        df["humidity"],
        errors="coerce"
    )

    # --------------------------------------------------------
    # Bersihkan data
    # --------------------------------------------------------

    df = df.dropna(
        subset=[
            "timestamp",
            "soil",
            "temperature",
            "humidity"
        ]
    )

    df = df.sort_values(
        "timestamp"
    )

    # Hilangkan timestamp duplikat
    df = df.drop_duplicates(
        subset=["timestamp"],
        keep="last"
    )

    # --------------------------------------------------------
    # Ambil 21 data terakhir
    # --------------------------------------------------------

    df = df.tail(LOOKBACK).copy()

    print("\nJumlah record yang digunakan:")
    print(len(df))

    if len(df) < LOOKBACK:
        raise RuntimeError(
            f"Data sensor baru {len(df)} record.\n"
            f"LSTM membutuhkan minimal {LOOKBACK} record."
        )

    print("\n21 DATA SENSOR REAL YANG DIGUNAKAN:")
    print(
        df[
            [
                "timestamp",
                "soil",
                "temperature",
                "humidity"
            ]
        ].to_string(index=False)
    )

    # --------------------------------------------------------
    # Buat fitur waktu
    #
    # SAMA PERSIS dengan train_lstm.py
    # --------------------------------------------------------

    df["hour"] = (
        df["timestamp"].dt.hour
        + df["timestamp"].dt.minute / 60.0
    )

    df["day_index"] = (
        (
            df["timestamp"]
            - df["timestamp"].min()
        ).dt.total_seconds()
        / 86400.0
    )

    # --------------------------------------------------------
    # Fitur HARUS sama dengan training
    # --------------------------------------------------------

    feature_cols = [
        "soil",
        "temperature",
        "humidity",
        "day_index",
        "hour"
    ]

    input_df = df[feature_cols].copy()

    print("\nFITUR INPUT LSTM:")
    print(input_df.to_string(index=False))

    # --------------------------------------------------------
    # Load metadata
    # --------------------------------------------------------

    with open(META_PATH, "r", encoding="utf-8") as f:
        metadata = json.load(f)

    # Fitur yang digunakan saat training.
    # Harus sama dengan fitur yang dipakai saat prediction.
    feature_cols = [
        "soil",
        "temperature",
        "humidity",
        "day_index",
        "hour"
    ]

    # Dukungan untuk dua nama key metadata: "feature_cols" atau "features"
    trained_features = metadata.get("feature_cols")
    if trained_features is None:
        trained_features = metadata.get("features")

    print("\nFitur saat training:")
    print(trained_features)

    # Jika metadata tidak menyimpan daftar fitur, gunakan fitur training di atas.
    if trained_features is None:
        trained_features = feature_cols

    # Pastikan jumlah dan urutan fitur sesuai.
    if trained_features != feature_cols:
        raise RuntimeError(
            "\nFitur training dan prediction TIDAK SAMA.\n\n"
            f"Training : {trained_features}\n"
            f"Predict  : {feature_cols}\n"
        )

    # --------------------------------------------------------
    # Load scaler dan model
    # --------------------------------------------------------

    x_scaler = joblib.load(
        X_SCALER_PATH
    )

    y_scaler = joblib.load(
        Y_SCALER_PATH
    )

    model = tf.keras.models.load_model(
        MODEL_PATH
    )

    # --------------------------------------------------------
    # Scaling
    # --------------------------------------------------------

    X_raw = input_df[
        feature_cols
    ].values.astype(np.float32)

    X_scaled = x_scaler.transform(
        X_raw
    )

    # --------------------------------------------------------
    # Bentuk input LSTM
    # --------------------------------------------------------

    X_input = X_scaled.reshape(
        1,
        LOOKBACK,
        len(feature_cols)
    )

    print("\nShape input:")
    print(X_input.shape)

    # --------------------------------------------------------
    # Prediksi
    # --------------------------------------------------------

    prediction_scaled = model.predict(
        X_input,
        verbose=0
    )[0]

    # --------------------------------------------------------
    # Kembalikan ke nilai asli
    # --------------------------------------------------------

    prediction = y_scaler.inverse_transform(
        prediction_scaled.reshape(-1, 1)
    ).reshape(-1)

    # Batasi maturity 0 - 100%
    prediction = np.clip(
        prediction,
        0,
        100
    )

    # --------------------------------------------------------
    # Buat hasil prediksi
    # --------------------------------------------------------

    last_timestamp = df[
        "timestamp"
    ].iloc[-1]

    forecast = []

    for step, value in enumerate(
        prediction,
        start=1
    ):

        future_time = (
            last_timestamp
            + pd.Timedelta(hours=8 * step)
        )

        forecast.append({
            "step": step,
            "day": ((step - 1) // OBSERVATIONS_PER_DAY) + 1,
            "observation": ((step - 1) % OBSERVATIONS_PER_DAY) + 1,
            "timestamp": future_time.strftime(
                "%Y-%m-%d %H:%M:%S"
            ),
            "predicted_maturity": round(
                float(value),
                2
            )
        })

    # --------------------------------------------------------
    # Hasil
    # --------------------------------------------------------

    result = {
        "updatedAt": pd.Timestamp.now().strftime(
            "%Y-%m-%d %H:%M:%S"
        ),
        "model": "LSTM",
        "source": "Firebase /history - sensor real",
        "lookback": LOOKBACK,
        "horizon": len(forecast),
        "inputRecords": len(df),
        "forecastDays": 4,
        "forecast": forecast
    }

    # --------------------------------------------------------
    # Kirim ke Firebase
    # --------------------------------------------------------

    response = requests.put(
        LSTM_URL,
        json=result,
        timeout=30
    )

    response.raise_for_status()

    # --------------------------------------------------------
    # Tampilkan hasil
    # --------------------------------------------------------

    print("\n" + "=" * 70)
    print("PREDIKSI LSTM")
    print("=" * 70)

    print(
        json.dumps(
            result,
            indent=4
        )
    )

    print("\n==========================================")
    print("Prediksi berhasil dikirim ke:")
    print("/lstm/latest")
    print("==========================================")


# ============================================================
# RUN
# ============================================================

if __name__ == "__main__":
    main()
