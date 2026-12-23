// ============================================================
// SMART FARMING - HISTORY
// DATA SENSOR + RIWAYAT CNN DARI FIREBASE
// ============================================================

const DATABASE_URL =
    "https://selada-a9428-default-rtdb.asia-southeast1.firebasedatabase.app";

const HISTORY_URL =
    DATABASE_URL + "/history.json";

const CNN_HISTORY_URL =
    DATABASE_URL + "/cnn_history.json";

let cnnHistoryCache = [];
let selectedCNNHistoryId = null;


// ============================================================
// UTILITAS
// ============================================================

function parseDate(value) {

    if (!value) {
        return new Date(0);
    }

    const text = String(value).trim();

    // ISO sudah aman
    const direct = new Date(text);

    if (!Number.isNaN(direct.getTime())) {
        return direct;
    }

    // Format umum: YYYY-MM-DD HH:mm:ss
    const normalized =
        text.includes(" ")
            ? text.replace(" ", "T")
            : text;

    const date =
        new Date(normalized);

    return Number.isNaN(date.getTime())
        ? new Date(0)
        : date;
}


function formatDate(value) {

    const date =
        parseDate(value);

    if (date.getTime() === 0) {
        return {
            day: "-",
            time: "-"
        };
    }

    return {
        day: date.toLocaleDateString(
            "id-ID",
            {
                weekday: "long",
                day: "2-digit",
                month: "2-digit",
                year: "numeric"
            }
        ),
        time: date.toLocaleTimeString(
            "id-ID",
            {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit"
            }
        )
    };
}


function formatNumber(value, decimals = 1) {

    const number =
        Number(value);

    if (Number.isNaN(number)) {
        return "-";
    }

    return number.toFixed(decimals);
}


function escapeHTML(value) {

    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}


function normalizePump(value) {

    return (
        value === true ||
        value === 1 ||
        value === "1" ||
        String(value).toLowerCase() === "true" ||
        String(value).toLowerCase() === "on"
    );
}


function confidenceText(value) {

    if (
        value === null ||
        value === undefined ||
        value === ""
    ) {
        return "--";
    }

    let number =
        Number(value);

    if (Number.isNaN(number)) {
        return String(value);
    }

    if (number <= 1) {
        number *= 100;
    }

    return number.toFixed(1) + "%";
}


// ============================================================
// HISTORY DATA SENSOR
// ============================================================

async function loadHistory() {

    const body =
        document.getElementById(
            "historyTableBody"
        );

    const empty =
        document.getElementById(
            "emptyHistory"
        );

    const count =
        document.getElementById(
            "dataCount"
        );

    if (!body) {
        return;
    }

    try {

        const response =
            await fetch(
                HISTORY_URL +
                "?t=" +
                Date.now(),
                {
                    cache: "no-store"
                }
            );

        if (!response.ok) {
            throw new Error(
                "HTTP " +
                response.status
            );
        }

        const data =
            await response.json();

        if (!data) {

            body.innerHTML = "";

            if (empty) {
                empty.style.display = "flex";
            }

            if (count) {
                count.textContent = "0";
            }

            return;
        }

        let rows =
            Object.entries(data)
                .map(
                    ([id, value]) => ({
                        id,
                        ...(value || {})
                    })
                );

        rows.sort(
            (a, b) =>
                parseDate(b.timestamp) -
                parseDate(a.timestamp)
        );

        const latestRows =
            rows.slice(0, 200);

        if (count) {
            count.textContent =
                rows.length;
        }

        if (empty) {
            empty.style.display =
                latestRows.length
                    ? "none"
                    : "flex";
        }

        body.innerHTML =
            latestRows.map(
                item => {

                    const date =
                        formatDate(
                            item.timestamp
                        );

                    const pump =
                        normalizePump(
                            item.pump
                        );

                    return `
                        <tr>

                            <td>
                                <span class="day-text">
                                    ${escapeHTML(date.day)}
                                </span>
                            </td>

                            <td>
                                <span class="time-text">
                                    ${escapeHTML(date.time)}
                                </span>
                            </td>

                            <td>
                                ${formatNumber(
                                    item.temperature,
                                    1
                                )} °C
                            </td>

                            <td>
                                ${formatNumber(
                                    item.humidity,
                                    1
                                )} %
                            </td>

                            <td>
                                ${formatNumber(
                                    item.soil,
                                    0
                                )} %
                            </td>

                            <td>
                                <span
                                    class="pump-status ${
                                        pump
                                            ? "pump-on"
                                            : "pump-off"
                                    }"
                                >
                                    <span></span>
                                    ${
                                        pump
                                            ? "ON"
                                            : "OFF"
                                    }
                                </span>
                            </td>

                        </tr>
                    `;
                }
            ).join("");

    } catch (error) {

        console.error(
            "Gagal mengambil history Firebase:",
            error
        );

        body.innerHTML = `
            <tr>
                <td colspan="6">
                    Gagal mengambil data dari Firebase.
                </td>
            </tr>
        `;

    }
}


// ============================================================
// HISTORY CNN
// ============================================================

async function loadCNNHistory() {

    const body =
        document.getElementById(
            "cnnHistoryTableBody"
        );

    const empty =
        document.getElementById(
            "emptyCnnHistory"
        );

    const count =
        document.getElementById(
            "cnnHistoryCount"
        );

    if (!body) {
        return;
    }

    try {

        const response =
            await fetch(
                CNN_HISTORY_URL +
                "?t=" +
                Date.now(),
                {
                    cache: "no-store"
                }
            );

        if (!response.ok) {
            throw new Error(
                "HTTP " +
                response.status
            );
        }

        const data =
            await response.json();

        if (!data) {

            cnnHistoryCache = [];

            body.innerHTML = "";

            if (count) {
                count.textContent = "0";
            }

            if (empty) {
                empty.style.display = "flex";
            }

            return;
        }

        cnnHistoryCache =
            Object.entries(data)
                .map(
                    ([id, value]) => ({
                        id,
                        ...(value || {})
                    })
                )
                .sort(
                    (a, b) =>
                        parseDate(b.timestamp) -
                        parseDate(a.timestamp)
                );

        if (count) {
            count.textContent =
                cnnHistoryCache.length;
        }

        if (empty) {
            empty.style.display =
                cnnHistoryCache.length
                    ? "none"
                    : "flex";
        }

        body.innerHTML =
            cnnHistoryCache.map(
                item => {

                    const date =
                        formatDate(
                            item.timestamp
                        );

                    // Mendukung dua format data: struktur lama (item.cnn.*)
                    // dan format datar yang disimpan oleh halaman cnn.js.
                    const cnnData = item.cnn || item;
                    const prediction =
                        cnnData.prediction || cnnData.phase ||
                        "Belum dianalisis";

                    const status =
                        cnnData.status || cnnData.analysisStatus ||
                        (cnnData.prediction || cnnData.phase ? "Selesai" : "Menunggu model");

                    const source =
                        item.source === "esp32cam"
                            ? "ESP32-CAM"
                            : "Upload";

                    const statusClass =
                        (cnnData.prediction || cnnData.phase)
                            ? "cnn-status-done"
                            : "cnn-status-waiting";

                    return `
                        <tr>

                            <td>
                                ${escapeHTML(date.day)}
                            </td>

                            <td>
                                ${escapeHTML(date.time)}
                            </td>

                            <td>
                                ${source}
                            </td>

                            <td>
                                <strong>
                                    ${escapeHTML(prediction)}
                                </strong>
                            </td>

                            <td>
                                ${confidenceText(
                                    cnnData.confidence
                                )}
                            </td>

                            <td>
                                <span class="${statusClass}">
                                    ${escapeHTML(status)}
                                </span>
                            </td>

                            <td>
                                <button
                                    type="button"
                                    class="history-detail-button"
                                    data-cnn-id="${escapeHTML(item.id)}"
                                >
                                    Detail
                                </button>
                            </td>

                        </tr>
                    `;
                }
            ).join("");

        bindCNNDetailButtons();

    } catch (error) {

        console.error(
            "Gagal mengambil history CNN:",
            error
        );

        body.innerHTML = `
            <tr>
                <td colspan="7">
                    Gagal mengambil riwayat CNN dari Firebase.
                </td>
            </tr>
        `;

    }
}


// ============================================================
// DETAIL CNN
// ============================================================

function bindCNNDetailButtons() {

    document
        .querySelectorAll(
            ".history-detail-button"
        )
        .forEach(
            button => {

                button.addEventListener(
                    "click",
                    function () {

                        const id =
                            this.dataset.cnnId;

                        openCNNDetail(id);

                    }
                );

            }
        );
}


function openCNNDetail(id) {

    const item =
        cnnHistoryCache.find(
            entry =>
                String(entry.id) ===
                String(id)
        );

    if (!item) {
        return;
    }

    // Riwayat baru dari cnn.js menyimpan properti secara datar,
    // sedangkan riwayat lama dapat memakai objek cnn dan sensor.
    const cnnData = item.cnn || item;
    const sensorData = item.sensor || item;

    selectedCNNHistoryId =
        item.id;

    const modal =
        document.getElementById(
            "cnnDetailModal"
        );

    if (!modal) {
        return;
    }

    const date =
        formatDate(
            item.timestamp
        );

    const image =
        document.getElementById(
            "cnnDetailImage"
        );

    if (image) {

        image.src =
            item.image ||
            item.imageUrl ||
            "";

        image.alt =
            "Foto tanaman " +
            date.day;
    }

    const title =
        document.getElementById(
            "cnnDetailTitle"
        );

    if (title) {
        title.textContent =
            (cnnData.prediction || cnnData.phase)
                ? "Detail Analisis CNN"
                : "Detail Foto Tanaman";
    }

    setText(
        "cnnDetailSubtitle",
        `${date.day} • ${date.time}`
    );

    setText(
        "cnnDetailPrediction",
        cnnData.prediction || cnnData.phase ||
        "Belum dianalisis"
    );

    setText(
        "cnnDetailConfidence",
        cnnData.maturityPercent !== null &&
        cnnData.maturityPercent !== undefined
            ? "Tingkat kematangan: " + Number(cnnData.maturityPercent).toFixed(1) + "%"
            : "Tingkat kematangan: belum tersedia"
    );

    setText(
        "cnnDetailSource",
        item.source === "esp32cam"
            ? "ESP32-CAM"
            : "Upload"
    );

    setText(
        "cnnDetailAnalysisStatus",
        cnnData.status || cnnData.analysisStatus ||
        ((cnnData.prediction || cnnData.phase) ? "Selesai" : "Menunggu model CNN")
    );

    setText(
        "cnnDetailLeafWidth",
        formatMeasurement(
            cnnData.leafWidthCm,
            "cm"
        )
    );

    setText(
        "cnnDetailLeafArea",
        formatMeasurement(
            cnnData.leafAreaRatio,
            "%"
        )
    );

    setText(
        "cnnDetailMaturity",
        formatMeasurement(
            cnnData.maturityPercent ?? cnnData.maturity,
            "%"
        )
    );

    setText(
        "cnnDetailTime",
        `${date.day} ${date.time}`
    );

    setText(
        "cnnDetailTemperature",
        formatMeasurement(
            sensorData.temperature,
            "°C"
        )
    );

    setText(
        "cnnDetailHumidity",
        formatMeasurement(
            sensorData.humidity,
            "%"
        )
    );

    setText(
        "cnnDetailSoil",
        formatMeasurement(
            sensorData.soil,
            "%"
        )
    );

    setText(
        "cnnDetailPump",
        normalizePump(
            sensorData.pump
        )
            ? "ON"
            : "OFF"
    );


    // Informasi analisis disimpan datar oleh cnn.js; tampilkan seluruhnya di Detail.
    const extra = document.getElementById("cnnDetailExtra");
    if (extra) {
        const growth = cnnData.growth || {};
        const fmt = (value, unit = "") =>
            value === null || value === undefined || value === "" || !Number.isFinite(Number(value))
                ? "Tidak diisi / tidak tersedia"
                : `${Number(value).toFixed(2)} ${unit}`.trim();
        const growthComparison = growth.skipped
            ? "Dilewati (pengukuran manual opsional tidak diisi)"
            : growth.comparisonAvailable
                ? `Tinggi ${Number(growth.heightDeltaPct).toFixed(1)}%; lebar daun ${Number(growth.widthDeltaPct).toFixed(1)}% dibanding pengamatan sebelumnya`
                : (growth.phaseReason || "Belum ada data pembanding");
        const details = [
            ["Tinggi tanaman aktual", fmt(cnnData.manualHeightCm, "cm")],
            ["Lebar daun aktual", fmt(cnnData.manualLeafWidthCm, "cm")],
            ["Lebar area daun pada foto", fmt(cnnData.leafWidthPixels, "piksel")],
            ["Tinggi area daun pada foto", fmt(cnnData.leafHeightPixels, "piksel")],
            ["Perbandingan pertumbuhan", growthComparison],
            ["Alasan evaluasi", cnnData.phaseReason || growth.phaseReason || "Tidak tersedia"],
            ["Status kesiapan panen", cnnData.harvestAssessment || "Belum dapat dipastikan"],
            ["Mode analisis", cnnData.mode || cnnData.analysisType || "Tidak tersedia"]
        ];
        const diseases = Array.isArray(cnnData.diseaseFindings) ? cnnData.diseaseFindings : [];
        extra.innerHTML = `
            <h3>Informasi Hasil Analisis</h3>
            <div class="cnn-extra-grid">
                ${details.map(([label, value]) => `
                    <div><span>${escapeHTML(label)}</span><strong>${escapeHTML(value)}</strong></div>
                `).join("")}
            </div>
            ${diseases.length ? `
                <h3 style="margin-top:16px;">Indikasi Visual Daun</h3>
                <div class="cnn-extra-grid">
                    ${diseases.map(d => `<div><span>${escapeHTML(d.name || "Indikasi")}</span><strong>${escapeHTML(d.note || `${d.pct ?? "--"}% area • ${d.level || "--"}`)}</strong></div>`).join("")}
                </div>` : ""}
        `;
    }

    const analyzeButton =
        document.getElementById(
            "cnnAnalyzeAgainButton"
        );

    if (analyzeButton) {

        analyzeButton.style.display =
            (cnnData.prediction || cnnData.phase)
                ? "none"
                : "inline-flex";

    }


    modal.classList.add("open");

    modal.setAttribute(
        "aria-hidden",
        "false"
    );
}


function setText(id, value) {

    const element =
        document.getElementById(id);

    if (element) {
        element.textContent =
            value;
    }
}


function formatMeasurement(value, unit = "") {

    if (
        value === null ||
        value === undefined ||
        value === ""
    ) {
        return "--";
    }

    const number =
        Number(value);

    if (Number.isNaN(number)) {
        return String(value);
    }

    return (
        number.toFixed(1) +
        (unit ? " " + unit : "")
    );
}


function closeCNNDetail() {

    const modal =
        document.getElementById(
            "cnnDetailModal"
        );

    if (!modal) {
        return;
    }

    modal.classList.remove("open");

    modal.setAttribute(
        "aria-hidden",
        "true"
    );

    selectedCNNHistoryId = null;
}


// ============================================================
// MODAL EVENTS
// ============================================================

function initCNNDetailModal() {

    const closeButton =
        document.getElementById(
            "cnnDetailClose"
        );

    const backdrop =
        document.getElementById(
            "cnnDetailBackdrop"
        );

    if (closeButton) {
        closeButton.addEventListener(
            "click",
            closeCNNDetail
        );
    }

    if (backdrop) {
        backdrop.addEventListener(
            "click",
            closeCNNDetail
        );
    }

    document.addEventListener(
        "keydown",
        event => {

            if (event.key === "Escape") {
                closeCNNDetail();
            }

        }
    );
}


// ============================================================
// LOAD
// ============================================================

function updateDate() {

    const element =
        document.getElementById(
            "currentDate"
        );

    if (element) {

        element.textContent =
            new Date().toLocaleDateString(
                "id-ID",
                {
                    weekday: "long",
                    day: "2-digit",
                    month: "long",
                    year: "numeric"
                }
            );
    }
}


async function initHistoryPage() {

    updateDate();

    initCNNDetailModal();
    initHistoryExport();

    await Promise.all([
        loadHistory(),
        loadCNNHistory()
    ]);

    const update =
        document.getElementById(
            "lastUpdate"
        );

    if (update) {
        update.textContent =
            new Date().toLocaleTimeString(
                "id-ID"
            );
    }
}


initHistoryPage();


setInterval(
    async function () {

        await Promise.all([
            loadHistory(),
            loadCNNHistory()
        ]);

        const update =
            document.getElementById(
                "lastUpdate"
            );

        if (update) {
            update.textContent =
                new Date().toLocaleTimeString(
                    "id-ID"
                );
        }

    },
    10000
);


// ============================================================
// EKSPOR RIWAYAT SENSOR KE EXCEL
// ============================================================

function getExportDate(value) {
    const date = parseDate(value);
    if (!date || date.getTime() === 0) return '';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

async function exportHistoryToExcel(filtered) {
    const status = document.getElementById('exportStatus');
    const buttons = [document.getElementById('exportAllExcel'), document.getElementById('exportFilteredExcel')];
    const startInput = document.getElementById('exportStartDate');
    const endInput = document.getElementById('exportEndDate');
    if (typeof XLSX === 'undefined') {
        if (status) status.textContent = 'Komponen Excel belum berhasil dimuat. Periksa koneksi internet lalu coba kembali.';
        return;
    }
    if (filtered && startInput?.value && endInput?.value && startInput.value > endInput.value) {
        if (status) status.textContent = 'Tanggal awal tidak boleh melewati tanggal akhir.';
        return;
    }
    buttons.forEach(button => { if (button) button.disabled = true; });
    if (status) status.textContent = 'Mengambil seluruh riwayat sensor dari Firebase...';
    try {
        const response = await fetch(HISTORY_URL + '?t=' + Date.now(), { cache: 'no-store' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        let rows = Object.entries(data || {}).map(([id, value]) => ({ id, ...(value || {}) }));
        if (filtered) {
            const start = startInput?.value || '';
            const end = endInput?.value || '';
            if (!start && !end) throw new Error('Pilih minimal tanggal awal atau tanggal akhir.');
            rows = rows.filter(item => {
                const day = getExportDate(item.timestamp);
                if (!day) return false;
                return (!start || day >= start) && (!end || day <= end);
            });
        }
        rows.sort((a, b) => parseDate(a.timestamp) - parseDate(b.timestamp));
        if (!rows.length) throw new Error('Tidak ada data pada periode yang dipilih.');
        const excelRows = rows.map((item, index) => {
            const date = parseDate(item.timestamp);
            return {
                'No': index + 1,
                'Tanggal': date.getTime() ? date.toLocaleDateString('id-ID') : '-',
                'Waktu': date.getTime() ? date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-',
                'Suhu Udara (°C)': item.temperature ?? '',
                'Kelembapan Udara (%)': item.humidity ?? '',
                'Kelembapan Tanah (%)': item.soil ?? '',
                'Nilai Soil Raw': item.soilRaw ?? '',
                'Status Pompa': normalizePump(item.pump) ? 'ON' : 'OFF',
                'Sumber Data': item.source || 'ESP32',
                'Firebase Record ID': item.id
            };
        });
        const worksheet = XLSX.utils.json_to_sheet(excelRows);
        worksheet['!cols'] = [
            { wch: 7 }, { wch: 16 }, { wch: 14 }, { wch: 18 }, { wch: 22 },
            { wch: 22 }, { wch: 17 }, { wch: 15 }, { wch: 16 }, { wch: 32 }
        ];
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, 'Riwayat Sensor');
        const period = filtered
            ? `${startInput?.value || 'awal'}_sampai_${endInput?.value || 'terakhir'}`
            : 'semua_data';
        XLSX.writeFile(workbook, `Riwayat_Sensor_Selada_${period}.xlsx`);
        if (status) status.textContent = `Berhasil menyiapkan ${rows.length} data. File Excel sudah diunduh; data Firebase tidak dihapus.`;
    } catch (error) {
        console.error('Ekspor Excel gagal:', error);
        if (status) status.textContent = error.message || 'Ekspor gagal. Periksa koneksi Firebase dan coba lagi.';
    } finally {
        buttons.forEach(button => { if (button) button.disabled = false; });
    }
}

function initHistoryExport() {
    document.getElementById('exportAllExcel')?.addEventListener('click', () => exportHistoryToExcel(false));
    document.getElementById('exportFilteredExcel')?.addEventListener('click', () => exportHistoryToExcel(true));
}
