"""
SMART FARMING - TRAINING CNN
============================

Struktur dataset yang disarankan:

dataset/
├── masa_pertumbuhan/
│   ├── gambar1.jpg
│   └── ...
├── mendekati_panen/
│   ├── gambar1.jpg
│   └── ...
└── siap_panen/
    ├── gambar1.jpg
    └── ...

Jalankan:
    python train_cnn.py --dataset ./dataset

Output:
    cnn_model.keras
    class_names.json
"""

from pathlib import Path
import argparse
import json

import tensorflow as tf
from tensorflow import keras
from tensorflow.keras import layers


IMG_SIZE = (224, 224)
BATCH_SIZE = 16
SEED = 42
EPOCHS = 30

CLASS_NAMES = [
    "masa_pertumbuhan",
    "mendekati_panen",
    "siap_panen",
]


def build_model(num_classes):
    inputs = keras.Input(
        shape=(*IMG_SIZE, 3)
    )

    x = layers.Conv2D(
        32,
        3,
        padding="same",
        activation="relu"
    )(inputs)
    x = layers.BatchNormalization()(x)
    x = layers.MaxPooling2D()(x)

    x = layers.Conv2D(
        64,
        3,
        padding="same",
        activation="relu"
    )(x)
    x = layers.BatchNormalization()(x)
    x = layers.MaxPooling2D()(x)

    x = layers.Conv2D(
        128,
        3,
        padding="same",
        activation="relu"
    )(x)
    x = layers.BatchNormalization()(x)

    # Spatial Attention sederhana:
    # attention berdasarkan rata-rata dan maksimum channel.
    avg_map = layers.Lambda(
        lambda t: tf.reduce_mean(
            t,
            axis=-1,
            keepdims=True
        )
    )(x)

    max_map = layers.Lambda(
        lambda t: tf.reduce_max(
            t,
            axis=-1,
            keepdims=True
        )
    )(x)

    attention = layers.Concatenate()(
        [avg_map, max_map]
    )

    attention = layers.Conv2D(
        1,
        7,
        padding="same",
        activation="sigmoid"
    )(attention)

    x = layers.Multiply()(
        [x, attention]
    )

    x = layers.MaxPooling2D()(x)

    x = layers.Conv2D(
        256,
        3,
        padding="same",
        activation="relu"
    )(x)

    x = layers.GlobalAveragePooling2D()(x)

    x = layers.Dropout(0.35)(x)

    x = layers.Dense(
        128,
        activation="relu"
    )(x)

    x = layers.Dropout(0.25)(x)

    outputs = layers.Dense(
        num_classes,
        activation="softmax"
    )(x)

    return keras.Model(
        inputs,
        outputs,
        name="Lettuce_CNN_Spatial_Attention"
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--dataset",
        required=True,
        help="Folder dataset"
    )
    args = parser.parse_args()

    dataset_dir = Path(args.dataset)

    if not dataset_dir.exists():
        raise FileNotFoundError(
            f"Dataset tidak ditemukan: {dataset_dir}"
        )

    train_ds = keras.utils.image_dataset_from_directory(
        dataset_dir,
        labels="inferred",
        label_mode="int",
        class_names=CLASS_NAMES,
        validation_split=0.2,
        subset="training",
        seed=SEED,
        image_size=IMG_SIZE,
        batch_size=BATCH_SIZE,
        shuffle=True
    )

    val_ds = keras.utils.image_dataset_from_directory(
        dataset_dir,
        labels="inferred",
        label_mode="int",
        class_names=CLASS_NAMES,
        validation_split=0.2,
        subset="validation",
        seed=SEED,
        image_size=IMG_SIZE,
        batch_size=BATCH_SIZE,
        shuffle=False
    )

    augmentation = keras.Sequential([
        layers.RandomFlip("horizontal"),
        layers.RandomRotation(0.08),
        layers.RandomZoom(0.10),
        layers.RandomContrast(0.10),
    ])

    autotune = tf.data.AUTOTUNE

    train_ds = train_ds.map(
        lambda x, y: (
            augmentation(x, training=True),
            y
        ),
        num_parallel_calls=autotune
    )

    train_ds = train_ds.prefetch(autotune)
    val_ds = val_ds.prefetch(autotune)

    model = build_model(
        len(CLASS_NAMES)
    )

    model.compile(
        optimizer=keras.optimizers.Adam(
            learning_rate=1e-3
        ),
        loss="sparse_categorical_crossentropy",
        metrics=["accuracy"]
    )

    model.summary()

    callbacks = [
        keras.callbacks.EarlyStopping(
            monitor="val_loss",
            patience=6,
            restore_best_weights=True
        ),
        keras.callbacks.ReduceLROnPlateau(
            monitor="val_loss",
            factor=0.5,
            patience=3,
            min_lr=1e-6
        ),
        keras.callbacks.ModelCheckpoint(
            "cnn_model.keras",
            monitor="val_accuracy",
            save_best_only=True
        )
    ]

    model.fit(
        train_ds,
        validation_data=val_ds,
        epochs=EPOCHS,
        callbacks=callbacks
    )

    with open(
        "class_names.json",
        "w",
        encoding="utf-8"
    ) as file:
        json.dump(
            CLASS_NAMES,
            file,
            ensure_ascii=False,
            indent=2
        )

    print()
    print("Training selesai.")
    print("Model : cnn_model.keras")
    print("Label : class_names.json")


if __name__ == "__main__":
    main()
