
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import requests
import tensorflow as tf


# ============================================================
# KONFIGURASI DIREKTORI
# ============================================================

BASE_DIR = Path(__file__).resolve().parent.parent

MODEL_PATH = BASE_DIR / "lstm_model.keras"
X_SCALER_PATH = BASE_DIR / "lstm_x_scaler.pkl"
Y_SCALER_PATH = BASE_DIR / "lstm_y_scaler.pkl"
META_PATH = BASE_DIR / "lstm_metadata.json"


# ============================================================
# FIREBASE
# ============================================================

DATABASE_URL = (
    "https://selada-a9428-default-rtdb.asia-southeast1.firebasedatabase.app"
)

HISTORY_URL = DATABASE_URL + "/history.json"
LSTM_URL = DATABASE_URL + "/lstm/latest.json"


# ============================================================
# KONFIGURASI PREDIKSI
# ============================================================

LOOKBACK = 21
OBSERVATIONS_PER_DAY = 3
EXPECTED_FEATURES = [
    "soil",
    "temperature",
    "humidity",
    "day_index",
    "hour"
]


# ============================================================
# AMBIL DATA FIREBASE
# ============================================================

def get_json(url):

    response = requests.get(
        url,
        timeout=30
    )

    response.raise_for_status()

    return response.json()


# ============================================================
# LOAD MODEL DAN METADATA
# ============================================================

def load_model_files():

    required_files = [
        MODEL_PATH,
        X_SCALER_PATH,
        Y_SCALER_PATH,
        META_PATH
    ]

    for path in required_files:

        if not path.exists():

            raise FileNotFoundError(
                f"File tidak ditemukan: {path}"
            )

    with open(
        META_PATH,
        "r",
        encoding="utf-8"
    ) as file:

        metadata = json.load(file)

    trained_features = metadata.get(
        "features",
        metadata.get("feature_cols")
    )

    if trained_features != EXPECTED_FEATURES:

        raise ValueError(
            "Urutan fitur model tidak sesuai.\n"
            f"Metadata: {trained_features}\n"
            f"Prediksi: {EXPECTED_FEATURES}"
        )

    if int(metadata.get("lookback", 0)) != LOOKBACK:

        raise ValueError(
            "Nilai lookback pada metadata tidak sesuai."
        )

    if int(metadata.get("horizon", 0)) != 12:

        raise ValueError(
            "Nilai horizon pada metadata tidak sesuai."
        )

    x_scaler = joblib.load(
        X_SCALER_PATH
    )

    y_scaler = joblib.load(
        Y_SCALER_PATH
    )

    model = tf.keras.models.load_model(
        MODEL_PATH,
        compile=False
    )

    return model, x_scaler, y_scaler, metadata


# ============================================================
# FIREBASE HISTORY MENJADI DATAFRAME
# ============================================================

def prepare_sensor_data(history_data):

    if not isinstance(history_data, dict):

        raise ValueError(
            "Format Firebase /history tidak sesuai."
        )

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

    if not rows:

        raise ValueError(
            "Tidak ditemukan data sensor di Firebase."
        )

    df = pd.DataFrame(rows)

    # Konversi tipe data

    df["timestamp"] = pd.to_datetime(
        df["timestamp"],
        errors="coerce"
    )

    for column in [
        "soil",
        "temperature",
        "humidity"
    ]:

        df[column] = pd.to_numeric(
            df[column],
            errors="coerce"
        )

    # Bersihkan data tidak valid

    df = df.dropna(
        subset=[
            "timestamp",
            "soil",
            "temperature",
            "humidity"
        ]
    )

    if df.empty:

        raise ValueError(
            "Semua data sensor tidak valid."
        )

    # Urutkan berdasarkan waktu

    df = df.sort_values(
        "timestamp"
    )

    # Hilangkan timestamp duplikat

    df = df.drop_duplicates(
        subset=["timestamp"],
        keep="last"
    )

    df = df.reset_index(
        drop=True
    )

    # ========================================================
    # FITUR WAKTU
    # Harus sama dengan proses training
    # ========================================================

    # Hitung dari seluruh riwayat sebelum dipotong menjadi 21 data.

    first_timestamp = df["timestamp"].min()

    df["day_index"] = (
        df["timestamp"] - first_timestamp
    ).dt.total_seconds() / 86400.0

    df["hour"] = (
        df["timestamp"].dt.hour
        + df["timestamp"].dt.minute / 60.0
    )

    return df


# ============================================================
# FUNGSI UTAMA PREDIKSI
# ============================================================

def run_prediction():

    print("=" * 60)

    print("SMART FARMING - LSTM PREDICTION")

    print("=" * 60)

    # --------------------------------------------------------
    # 1. Ambil data Firebase
    # --------------------------------------------------------

    history_data = get_json(
        HISTORY_URL
    ) or {}

    if not history_data:

        raise ValueError(
            "Firebase /history masih kosong."
        )

    # --------------------------------------------------------
    # 2. Persiapkan data sensor
    # --------------------------------------------------------

    df = prepare_sensor_data(
        history_data
    )

    total_records = len(df)

    print(
        f"Total data sensor valid: {total_records}"
    )

    # --------------------------------------------------------
    # 3. Ambil 21 data terakhir
    # --------------------------------------------------------

    if total_records < LOOKBACK:

        raise ValueError(
            f"Data sensor baru {total_records} record. "
            f"LSTM membutuhkan minimal {LOOKBACK} record."
        )

    input_df = df.tail(
        LOOKBACK
    ).copy()

    input_df = input_df.reset_index(
        drop=True
    )

    # --------------------------------------------------------
    # 4. Ambil fitur sesuai training
    # --------------------------------------------------------

    input_df = input_df[
        EXPECTED_FEATURES
    ].copy()

    if input_df.isnull().values.any():

        raise ValueError(
            "Terdapat nilai kosong pada fitur input LSTM."
        )

    X_raw = input_df.values.astype(
        np.float32
    )

    print(
        "Bentuk data input:",
        X_raw.shape
    )

    # --------------------------------------------------------
    # 5. Load model dan scaler
    # --------------------------------------------------------

    model, x_scaler, y_scaler, metadata = (
        load_model_files()
    )

    # --------------------------------------------------------
    # 6. Normalisasi data
    # --------------------------------------------------------

    X_scaled = x_scaler.transform(
        X_raw
    )

    # Bentuk input: (1, 21, 5)

    X_input = X_scaled.reshape(
        1,
        LOOKBACK,
        len(EXPECTED_FEATURES)
    )

    # --------------------------------------------------------
    # 7. Prediksi LSTM
    # --------------------------------------------------------

    prediction_scaled = model.predict(
        X_input,
        verbose=0
    )[0]

    expected_horizon = int(
        metadata["horizon"]
    )

    if len(prediction_scaled) != expected_horizon:

        raise ValueError(
            "Jumlah hasil prediksi tidak sesuai horizon model."
        )

    # --------------------------------------------------------
    # 8. Kembalikan ke nilai asli
    # --------------------------------------------------------

    prediction = y_scaler.inverse_transform(
        prediction_scaled.reshape(-1, 1)
    ).reshape(-1)

    # Batasi nilai maturity 0-100

    prediction = np.clip(
        prediction,
        0,
        100
    )

    # --------------------------------------------------------
    # 9. Buat jadwal prediksi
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

            "day": (
                (step - 1) // OBSERVATIONS_PER_DAY
            ) + 1,

            "observation": (
                (step - 1) % OBSERVATIONS_PER_DAY
            ) + 1,

            "timestamp": future_time.strftime(
                "%Y-%m-%d %H:%M:%S"
            ),

            "predicted_maturity": round(
                float(value),
                2
            )

        })

    # --------------------------------------------------------
    # 10. Hasil prediksi
    # --------------------------------------------------------

    result = {

        "updatedAt": pd.Timestamp.now().strftime(
            "%Y-%m-%d %H:%M:%S"
        ),

        "model": "LSTM",

        "source": "Firebase /history - sensor real",

        "lookback": LOOKBACK,

        "horizon": len(forecast),

        "inputRecords": len(input_df),

        "forecastDays": int(
            metadata.get("forecastDays", 4)
        ),

        "forecast": forecast

    }

    # --------------------------------------------------------
    # 11. Simpan hasil ke Firebase
    # --------------------------------------------------------

    response = requests.put(
        LSTM_URL,
        json=result,
        timeout=30
    )

    response.raise_for_status()

    print(
        "\nPrediksi berhasil dikirim ke Firebase."
    )

    print(
        json.dumps(
            result,
            indent=4,
            ensure_ascii=False
        )
    )

    return result


# ============================================================
# JALANKAN SECARA LOKAL
# ============================================================

def main():

    try:

        result = run_prediction()

        print(
            "\nPrediksi LSTM berhasil."
        )

        return result

    except Exception as error:

        print(
            "\nPREDIKSI GAGAL:",
            str(error)
        )

        raise


if __name__ == "__main__":

    main()
