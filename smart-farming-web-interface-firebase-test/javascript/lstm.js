// SMART FARMING - LSTM: prediksi 4 hari (12 titik, 3 observasi/hari)
const DATABASE_URL = "https://selada-a9428-default-rtdb.asia-southeast1.firebasedatabase.app";
const LSTM_URL = DATABASE_URL + "/lstm/latest.json";
const CNN_HISTORY_URL = DATABASE_URL + "/cnn_history.json";
const API_URL = "http://127.0.0.1:5001";

let predictionChart = null;
function el(id) { return document.getElementById(id); }

function setDate() {
    const target = el("currentDate");
    if (target) target.textContent = new Date().toLocaleDateString("id-ID", {
        weekday: "long", day: "2-digit", month: "long", year: "numeric"
    });
}
function updatePlantAge() {
    const input = el("plantingDate"), output = el("plantAge");
    if (!input || !output || !input.value) { if (output) output.value = "-- HST"; return; }
    const planted = new Date(input.value + "T00:00:00");
    const today = new Date(); today.setHours(0,0,0,0);
    const days = Math.max(0, Math.floor((today - planted) / 86400000));
    output.value = (days + 1) + " HST";
}
function formatDate(value) {
    const d = new Date(String(value || "").replace(" ", "T"));
    return Number.isNaN(d.getTime()) ? String(value || "") :
        d.toLocaleString("id-ID", { day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" });
}
function createChart(actualRows, forecast) {
    const canvas = el("predictionChart"), empty = el("predictionEmpty");
    if (!canvas || typeof Chart === "undefined") return;
    const actual = (actualRows || []).filter(x => Number.isFinite(Number(x.maturity)))
        .sort((a,b) => new Date(a.timestamp) - new Date(b.timestamp)).slice(-30);
    const future = (forecast || []).slice().sort((a,b) => Number(a.step)-Number(b.step));
    const labels = [...actual.map(x => formatDate(x.timestamp)), ...future.map(x => formatDate(x.timestamp))];
    const actualValues = [...actual.map(x => Number(x.maturity)), ...future.map(() => null)];
    const predictedValues = [...actual.map(() => null), ...future.map(x => Number(x.predicted_maturity))];
    if (predictionChart) predictionChart.destroy();
    if (empty) empty.style.display = labels.length ? "none" : "flex";
    predictionChart = new Chart(canvas.getContext("2d"), {
        type: "line",
        data: { labels, datasets: [
            { label:"Kematangan Aktual (CNN)", data:actualValues, borderColor:"#16a34a", backgroundColor:"rgba(22,163,74,.10)", borderWidth:2, pointRadius:2, tension:.25, spanGaps:false },
            { label:"Prediksi LSTM", data:predictedValues, borderColor:"#8b5cf6", backgroundColor:"rgba(139,92,246,.10)", borderWidth:3, pointRadius:3, tension:.3, borderDash:[6,5], spanGaps:false }
        ]},
        options: {
            responsive:true, maintainAspectRatio:false, interaction:{mode:"index",intersect:false},
            plugins:{ legend:{display:true,position:"top"}, tooltip:{callbacks:{label:c=>`${c.dataset.label}: ${Number(c.parsed.y).toFixed(2)}%`}}},
            scales:{ x:{title:{display:true,text:"Tanggal / Waktu"}}, y:{min:0,max:100,title:{display:true,text:"Tingkat kematangan (%)"}}}
        }
    });
}
function renderSummary(forecast) {
    const box = el("lstmSummary");
    if (!box) return;
    const groups = [1,2,3,4].map(day => {
        const items = forecast.filter(item => Number(item.day) === day);
        const vals = items.map(x => Number(x.predicted_maturity)).filter(Number.isFinite);
        const avg = vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : null;
        const last = items[items.length-1];
        return `<div class="lstm-summary-card"><span>Hari ke-${day}${last ? " • "+formatDate(last.timestamp).split(",")[0] : ""}</span><strong>${avg === null ? "--" : avg.toFixed(2)+"%"}</strong><small>${vals.length} dari 3 observasi</small></div>`;
    }).join("");
    box.innerHTML = groups;
}
async function fetchJson(url) {
    const r = await fetch(url + "?t=" + Date.now(), {cache:"no-store"});
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
}
async function loadLSTMPrediction() {
    try {
        const data = await fetchJson(LSTM_URL);
        if (!data || !Array.isArray(data.forecast)) throw new Error("Belum ada prediksi di Firebase.");
        const forecast = data.forecast.filter(x => x && x.timestamp && Number.isFinite(Number(x.predicted_maturity)));
        if (!forecast.length) throw new Error("Data prediksi kosong.");
        const history = await fetchJson(CNN_HISTORY_URL).catch(() => ({}));
        const actualRows = Object.values(history || {}).filter(x => x && x.timestamp && x.maturity !== null && x.maturity !== undefined);
        createChart(actualRows, forecast);
        renderSummary(forecast);
        const updated = el("lstmUpdated");
        if (updated) updated.innerHTML = `<span></span> Diperbarui ${data.updatedAt ? new Date(data.updatedAt).toLocaleString("id-ID") : ""}`;
    } catch (error) {
        console.warn("Prediksi LSTM belum tersedia:", error);
        const empty = el("predictionEmpty");
        if (empty) { empty.style.display="flex"; empty.querySelector("strong").textContent="Menunggu hasil prediksi LSTM"; empty.querySelector("span").textContent="Pilih tanggal tanam dan jalankan prediksi setelah layanan LSTM aktif."; }
    }
}
async function runPrediction() {
    const button = el("runLSTMPredictionButton"), message = el("lstmRunMessage");
    if (button) { button.disabled = true; button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Memproses...'; }
    if (message) message.textContent = "Mengambil 21 data sensor terbaru dan menjalankan model...";
    try {
        const response = await fetch(API_URL + "/predict", {
            method:"POST", headers:{"Content-Type":"application/json"},
            body:JSON.stringify({ plantingDate: el("plantingDate")?.value || null })
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Prediksi gagal dijalankan.");
        await loadLSTMPrediction();
        if (message) message.textContent = `Prediksi berhasil: ${result.horizon || 12} titik untuk 4 hari ke depan.`;
    } catch (error) {
        if (message) message.textContent = error.message + " Pastikan api_lstm.py sedang berjalan.";
    } finally {
        if (button) { button.disabled=false; button.innerHTML='<i class="fa-solid fa-brain"></i> Jalankan Prediksi'; }
    }
}
function init() {
    setDate();
    const dateInput = el("plantingDate");
    if (dateInput) {
        dateInput.addEventListener("change", updatePlantAge);
        // Default kosong agar pengguna memasukkan tanggal tanam sebenarnya.
    }
    updatePlantAge();
    if (el("runLSTMPredictionButton")) el("runLSTMPredictionButton").addEventListener("click", runPrediction);
    loadLSTMPrediction();
    setInterval(loadLSTMPrediction, 30000);
}
init();
