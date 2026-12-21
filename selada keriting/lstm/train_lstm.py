import requests
import json
import os
import pickle
import numpy as np
import pandas as pd

from sklearn.preprocessing import MinMaxScaler
from tensorflow.keras.models import Sequential
from tensorflow.keras.layers import Input, LSTM, Dropout, Dense
from tensorflow.keras.callbacks import EarlyStopping


# =========================================================
# FIREBASE
# =========================================================

DATABASE_URL = "https://selada-a9428-default-rtdb.asia-southeast1.firebasedatabase.app"

HISTORY_URL = DATABASE_URL + "/history.json"
CNN_HISTORY_URL = DATABASE_URL + "/cnn_history.json"


# =========================================================
# KONFIGURASI LSTM
# =========================================================

LOOKBACK = 21          # 21 data sensor terakhir
HORIZON = 12           # 12 prediksi
FORECAST_DAYS = 4      # 4 hari
OBSERVATIONS_PER_DAY = 3

EPOCHS = 50
BATCH_SIZE = 16


MODEL_PATH = "lstm_model.keras"
X_SCALER_PATH = "lstm_x_scaler.pkl"
Y_SCALER_PATH = "lstm_y_scaler.pkl"
META_PATH = "lstm_metadata.json"


FEATURES = [
    "soil",
    "temperature",
    "humidity",
    "day_index",
    "hour"
]

TARGET = "maturity"


# =========================================================
# AMBIL DATA FIREBASE
# =========================================================

def get_firebase_data(url):

    print(f"\nMengambil data:")
    print(url)

    response = requests.get(url, timeout=20)

    if response.status_code != 200:
        raise Exception(
            f"Gagal mengambil Firebase. "
            f"Status: {response.status_code}"
        )

    data = response.json()

    if not data:
        raise Exception("Data Firebase kosong.")

    return data


# =========================================================
# UBAH HISTORY SENSOR MENJADI DATAFRAME
# =========================================================

def prepare_sensor_data(history_data):

    rows = []

    for key, item in history_data.items():

        if not isinstance(item, dict):
            continue

        timestamp = item.get("timestamp")

        if not timestamp:
            continue

        try:

            soil = float(item.get("soil"))
            temperature = float(item.get("temperature"))
            humidity = float(item.get("humidity"))

        except (TypeError, ValueError):

            continue

        rows.append({
            "timestamp": timestamp,
            "soil": soil,
            "temperature": temperature,
            "humidity": humidity
        })

    if not rows:
        raise Exception(
            "Tidak ditemukan data sensor yang valid di /history."
        )

    df = pd.DataFrame(rows)

    df["timestamp"] = pd.to_datetime(
        df["timestamp"],
        errors="coerce"
    )

    df = df.dropna(subset=["timestamp"])

    df = df.sort_values("timestamp")

    df = df.drop_duplicates(
        subset=["timestamp"]
    )

    df = df.reset_index(drop=True)

    # Hari relatif sejak data pertama
    df["day_index"] = (
        df["timestamp"] - df["timestamp"].min()
    ).dt.total_seconds() / 86400.0

    # Jam dalam sehari
    df["hour"] = (
        df["timestamp"].dt.hour +
        df["timestamp"].dt.minute / 60.0
    )

    return df


# =========================================================
# UBAH CNN HISTORY
# =========================================================

def prepare_cnn_data(cnn_data):

    rows = []

    for key, item in cnn_data.items():

        if not isinstance(item, dict):
            continue

        timestamp = item.get("timestamp")

        maturity = item.get("maturity")

        if not timestamp or maturity is None:
            continue

        try:
            maturity = float(maturity)
        except (TypeError, ValueError):
            continue

        rows.append({
            "cnn_timestamp": timestamp,
            "maturity": maturity
        })

    if not rows:
        raise Exception(
            "Belum ada data maturityPercent dari cnn_history."
        )

    df = pd.DataFrame(rows)

    df["cnn_timestamp"] = pd.to_datetime(
        df["cnn_timestamp"],
        errors="coerce"
    )

    df = df.dropna(
        subset=["cnn_timestamp"]
    )

    df = df.sort_values("cnn_timestamp")

    df = df.drop_duplicates(
        subset=["cnn_timestamp"],
        keep="last"
    )

    return df


# =========================================================
# GABUNG SENSOR + HASIL CNN
# =========================================================

def merge_sensor_and_cnn(sensor_df, cnn_df):

    sensor_df = sensor_df.copy()
    cnn_df = cnn_df.copy()

    # Pastikan timestamp memiliki format yang sama
    sensor_df["timestamp"] = pd.to_datetime(
        sensor_df["timestamp"],
        errors="coerce",
        utc=True
    )

    cnn_df["cnn_timestamp"] = pd.to_datetime(
        cnn_df["cnn_timestamp"],
        errors="coerce",
        utc=True
    )

    # Hapus timestamp yang tidak valid
    sensor_df = sensor_df.dropna(
        subset=["timestamp"]
    )

    cnn_df = cnn_df.dropna(
        subset=["cnn_timestamp"]
    )

    # Hilangkan timezone agar keduanya benar-benar sama
    sensor_df["timestamp"] = (
        sensor_df["timestamp"]
        .dt.tz_localize(None)
    )

    cnn_df["cnn_timestamp"] = (
        cnn_df["cnn_timestamp"]
        .dt.tz_localize(None)
    )

    # Urutkan sebelum merge_asof
    sensor_df = sensor_df.sort_values(
        "timestamp"
    ).reset_index(drop=True)

    cnn_df = cnn_df.sort_values(
        "cnn_timestamp"
    ).reset_index(drop=True)

    # Gabungkan hasil CNN ke data sensor
    merged = pd.merge_asof(
        sensor_df,
        cnn_df,
        left_on="timestamp",
        right_on="cnn_timestamp",
        direction="backward"
    )

    # Hanya gunakan data yang sudah mempunyai maturity
    merged = merged.dropna(
        subset=["maturity"]
    )

    merged = merged.reset_index(
        drop=True
    )

    return merged


# =========================================================
# BUAT SEQUENCE LSTM
# =========================================================

def create_sequences(df):

    X = []
    y = []

    values_x = df[FEATURES].values
    values_y = df[TARGET].values

    total = len(df)

    required = LOOKBACK + HORIZON

    if total < required:

        raise Exception(
            "\nData belum cukup untuk training LSTM.\n"
            f"Data berlabel CNN : {total}\n"
            f"Minimal diperlukan: {required}\n"
            f"(LOOKBACK {LOOKBACK} + HORIZON {HORIZON})"
        )

    for i in range(
        total - LOOKBACK - HORIZON + 1
    ):

        x_window = values_x[
            i:i + LOOKBACK
        ]

        y_window = values_y[
            i + LOOKBACK:
            i + LOOKBACK + HORIZON
        ]

        X.append(x_window)
        y.append(y_window)

    return np.array(X), np.array(y)


# =========================================================
# MAIN
# =========================================================

def main():

    print("\n====================================")
    print("     TRAINING LSTM SMART FARMING")
    print("====================================")

    # -----------------------------------------------------
    # 1. Ambil sensor
    # -----------------------------------------------------

    history_data = get_firebase_data(
        HISTORY_URL
    )

    print(
        f"Data history Firebase: "
        f"{len(history_data)}"
    )

    # -----------------------------------------------------
    # 2. Ambil CNN
    # -----------------------------------------------------

    cnn_data = get_firebase_data(
        CNN_HISTORY_URL
    )

    print(
        f"Data CNN Firebase: "
        f"{len(cnn_data)}"
    )

    # -----------------------------------------------------
    # 3. Prepare sensor
    # -----------------------------------------------------

    sensor_df = prepare_sensor_data(
        history_data
    )

    print(
        f"Data sensor valid: "
        f"{len(sensor_df)}"
    )

    # -----------------------------------------------------
    # 4. Prepare CNN
    # -----------------------------------------------------

    cnn_df = prepare_cnn_data(
        cnn_data
    )

    print(
        f"Data CNN valid: "
        f"{len(cnn_df)}"
    )

    # -----------------------------------------------------
    # 5. Gabungkan
    # -----------------------------------------------------

    df = merge_sensor_and_cnn(
        sensor_df,
        cnn_df
    )

    print(
        f"Data sensor + CNN: "
        f"{len(df)}"
    )

    if len(df) < LOOKBACK + HORIZON:

        print("\n====================================")
        print("DATA BELUM CUKUP")
        print("====================================")

        print(
            f"\nSaat ini hanya ada {len(df)} "
            f"data yang sudah mempunyai label CNN."
        )

        print(
            f"Dibutuhkan minimal "
            f"{LOOKBACK + HORIZON} data."
        )

        print(
            "\nArtinya kamu perlu melakukan "
            "lebih banyak analisis foto CNN "
            "sampai data maturity terkumpul."
        )

        return

    # -----------------------------------------------------
    # 6. Tampilkan range data
    # -----------------------------------------------------

    print("\nRentang data:")

    print(
        df["timestamp"].min(),
        "sampai",
        df["timestamp"].max()
    )

    print("\nContoh data:")

    print(
        df[
            [
                "timestamp",
                "soil",
                "temperature",
                "humidity",
                "maturity"
            ]
        ].tail(10)
    )

    # -----------------------------------------------------
    # 7. Buat sequence
    # -----------------------------------------------------

    X_raw, y_raw = create_sequences(df)

    print("\nSequence:")
    print("X:", X_raw.shape)
    print("Y:", y_raw.shape)

    # -----------------------------------------------------
    # 8. Scaling
    # -----------------------------------------------------

    x_scaler = MinMaxScaler()
    y_scaler = MinMaxScaler()

    samples, timesteps, features = X_raw.shape

    X_2d = X_raw.reshape(
        -1,
        features
    )

    X_scaled = x_scaler.fit_transform(
        X_2d
    )

    X_scaled = X_scaled.reshape(
        samples,
        timesteps,
        features
    )

    y_scaled = y_scaler.fit_transform(
        y_raw.reshape(-1, 1)
    )

    y_scaled = y_scaled.reshape(
        y_raw.shape
    )

    # -----------------------------------------------------
    # 9. Split chronological
    # -----------------------------------------------------

    split = int(
        len(X_scaled) * 0.8
    )

    X_train = X_scaled[:split]
    X_test = X_scaled[split:]

    y_train = y_scaled[:split]
    y_test = y_scaled[split:]

    print("\nTraining:")
    print("X_train:", X_train.shape)
    print("y_train:", y_train.shape)

    print("\nTesting:")
    print("X_test:", X_test.shape)
    print("y_test:", y_test.shape)

    # -----------------------------------------------------
    # 10. Model
    # -----------------------------------------------------

    model = Sequential([

        Input(
            shape=(
                LOOKBACK,
                len(FEATURES)
            )
        ),

        LSTM(
            64,
            return_sequences=True
        ),

        Dropout(0.2),

        LSTM(32),

        Dropout(0.2),

        Dense(
            32,
            activation="relu"
        ),

        Dense(HORIZON)
    ])

    model.compile(
        optimizer="adam",
        loss="mse",
        metrics=["mae"]
    )

    model.summary()

    # -----------------------------------------------------
    # 11. Training
    # -----------------------------------------------------

    early_stop = EarlyStopping(
        monitor="val_loss",
        patience=8,
        restore_best_weights=True
    )

    print("\nMulai training...\n")

    model.fit(
        X_train,
        y_train,
        validation_data=(
            X_test,
            y_test
        ),
        epochs=EPOCHS,
        batch_size=BATCH_SIZE,
        callbacks=[early_stop],
        verbose=1
    )

    # -----------------------------------------------------
    # 12. Simpan model
    # -----------------------------------------------------

    model.save(
        MODEL_PATH
    )

    with open(
        X_SCALER_PATH,
        "wb"
    ) as f:

        pickle.dump(
            x_scaler,
            f
        )

    with open(
        Y_SCALER_PATH,
        "wb"
    ) as f:

        pickle.dump(
            y_scaler,
            f
        )

    metadata = {

        "model": "LSTM",

        "features": FEATURES,

        "target": TARGET,

        "lookback": LOOKBACK,

        "horizon": HORIZON,

        "forecastDays": FORECAST_DAYS,

        "observationsPerDay":
            OBSERVATIONS_PER_DAY,

        "source":
            "Firebase realtime sensor + CNN",

        "trainingRecords":
            len(df),

        "sequenceCount":
            len(X_scaled)
    }

    with open(
        META_PATH,
        "w",
        encoding="utf-8"
    ) as f:

        json.dump(
            metadata,
            f,
            indent=4
        )

    print("\n====================================")
    print("TRAINING SELESAI")
    print("====================================")

    print("\nFile yang berhasil dibuat:")

    print("✓", MODEL_PATH)
    print("✓", X_SCALER_PATH)
    print("✓", Y_SCALER_PATH)
    print("✓", META_PATH)

    print(
        "\nLSTM siap digunakan untuk prediksi."
    )


if __name__ == "__main__":
    main()