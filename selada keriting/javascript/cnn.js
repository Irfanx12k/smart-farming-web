// ============================================================
// SMART FARMING - ANALISIS CITRA SELADA
// Fungsi setara alur pada AgriAI Lettuce:
// upload/capture -> segmentasi warna -> lebar daun -> kematangan
// -> indikasi hama/penyakit -> simpan riwayat Firebase.
// Catatan: analisis warna/bentuk adalah estimasi visual, bukan
// diagnosis penyakit dan bukan prediksi CNN terlatih.
// ============================================================

const DATABASE_URL = "https://selada-a9428-default-rtdb.asia-southeast1.firebasedatabase.app";
const CNN_HISTORY_URL = DATABASE_URL + "/cnn_history.json";
const CURRENT_URL = DATABASE_URL + "/current.json";

// Kalibrasi awal mengikuti implementasi lama. Untuk ukuran cm akurat,
// foto harus memuat objek referensi/kalibrasi dengan ukuran diketahui.
const CALIBRATION_PX_PER_CM = 40;
const MAX_ANALYSIS_WIDTH = 1000;

let cameraIP = "";
let latestSensorData = { temperature: null, humidity: null, soil: null, pump: null };

function el(id) { return document.getElementById(id); }
function escapeHTML(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
}
function setStatus(text, active = false) {
    if (el("cameraStatus")) el("cameraStatus").textContent = text;
    if (el("cameraStatusDot")) el("cameraStatusDot").style.background = active ? "#22c55e" : "#94a3b8";
}
async function loadCurrentSensor() {
    try {
        const response = await fetch(CURRENT_URL + "?t=" + Date.now(), { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (!data) return;
        latestSensorData = {
            temperature: Number.isFinite(Number(data.temperature)) ? Number(data.temperature) : null,
            humidity: Number.isFinite(Number(data.humidity)) ? Number(data.humidity) : null,
            soil: Number.isFinite(Number(data.soil)) ? Number(data.soil) : null,
            pump: data.pump ?? null
        };
    } catch (error) { console.warn("Sensor Firebase tidak terbaca:", error); }
}
function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("Foto tidak dapat dibuka."));
        img.src = dataUrl;
    });
}
function compressImage(dataUrl, maxWidth = 900, quality = 0.78) {
    return loadImage(dataUrl).then(img => {
        const scale = Math.min(1, maxWidth / img.naturalWidth);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL("image/jpeg", quality);
    }).catch(() => dataUrl);
}
function rgbToHsv(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h *= 60; if (h < 0) h += 360;
    }
    return { h, s: max === 0 ? 0 : d / max, v: max };
}
function analyzeImage(dataUrl) {
    return loadImage(dataUrl).then(img => {
        const scale = Math.min(1, MAX_ANALYSIS_WIDTH / img.naturalWidth);
        const width = Math.max(1, Math.round(img.naturalWidth * scale));
        const height = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, width, height);
        const pixels = ctx.getImageData(0, 0, width, height);
        const d = pixels.data;
        const overlay = ctx.createImageData(width, height);
        let minX = width, maxX = -1, minY = height, maxY = -1;
        const counts = { green: 0, yellow: 0, brown: 0, dark: 0, hole: 0, leaf: 0 };
        const total = width * height;

        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const i = (y * width + x) * 4;
                const r = d[i], g = d[i + 1], b = d[i + 2];
                const hsv = rgbToHsv(r, g, b);
                const isGreen = hsv.h >= 65 && hsv.h <= 170 && hsv.s > 0.18 && g > r * 0.88;
                const isYellow = hsv.h >= 35 && hsv.h < 65 && hsv.s > 0.22 && r > 80 && g > 75;
                const isBrown = (hsv.h >= 10 && hsv.h < 40 && hsv.s > 0.20 && r > g && r > b);
                const isDark = hsv.v < 0.24 && (hsv.s > 0.12 || (r + g + b) / 3 < 45);
                const isLeaf = isGreen || isYellow || isBrown || isDark;
                let color = null;
                if (isGreen) { counts.green++; color = [32, 205, 92]; }
                else if (isYellow) { counts.yellow++; color = [255, 220, 0]; }
                else if (isBrown) { counts.brown++; color = [190, 105, 45]; }
                else if (isDark) { counts.dark++; color = [235, 55, 65]; }
                if (isLeaf) {
                    counts.leaf++;
                    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
                    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
                    // Biru menandai area sangat gelap di dalam area daun sebagai dugaan lubang.
                    if (isDark && color) color = [40, 135, 255];
                }
                if (color) {
                    overlay.data[i] = color[0]; overlay.data[i + 1] = color[1];
                    overlay.data[i + 2] = color[2]; overlay.data[i + 3] = 190;
                } else {
                    overlay.data[i] = r; overlay.data[i + 1] = g;
                    overlay.data[i + 2] = b; overlay.data[i + 3] = 0;
                }
            }
        }
        if (maxX < 0 || counts.leaf < 80) throw new Error("Area daun belum terdeteksi. Gunakan foto daun yang jelas dengan latar belakang kontras.");
        const boundsWidthPx = maxX - minX + 1;
        const boundsHeightPx = maxY - minY + 1;
        const leafWidthPxOriginal = boundsWidthPx / scale;
        const leafWidthCm = leafWidthPxOriginal / CALIBRATION_PX_PER_CM;
        const leafAreaRatio = counts.leaf / total * 100;
        const greenPct = counts.green / counts.leaf * 100;
        const yellowPct = counts.yellow / counts.leaf * 100;
        const brownPct = counts.brown / counts.leaf * 100;
        const darkPct = counts.dark / counts.leaf * 100;

        // Skor kematangan heuristik berbasis ukuran daun. Ambang ini perlu
        // dikalibrasi menggunakan pengukuran dan label panen dari penelitian.
        const maturity = Math.max(0, Math.min(100, (leafWidthCm / 9) * 100));
        let phase = "Masa Pertumbuhan";
        if (maturity >= 75) phase = "Siap Panen";
        else if (maturity >= 50) phase = "Mendekati Panen";
        const harvestReady = maturity >= 75;

        // Skor kelas ditampilkan sebagai estimasi berbasis aturan, bukan confidence CNN.
        let scores;
        if (maturity < 50) scores = [0.72, 0.23, 0.05];
        else if (maturity < 75) scores = [0.08, 0.78, 0.14];
        else scores = [0.01, 0.09, 0.90];
        const diseaseFindings = [];
        if (yellowPct >= 8) diseaseFindings.push({ name: "Daun menguning", pct: yellowPct, level: yellowPct >= 20 ? "Sedang" : "Ringan", note: "Terlihat area berwarna kuning; periksa nutrisi, umur daun, dan kondisi penyiraman." });
        if (brownPct >= 3) diseaseFindings.push({ name: "Nekrosis / bercak cokelat", pct: brownPct, level: brownPct >= 12 ? "Sedang" : "Ringan", note: "Terlihat area cokelat; periksa kondisi daun dan kemungkinan kerusakan jaringan." });
        if (darkPct >= 2) diseaseFindings.push({ name: "Bercak gelap / area gelap", pct: darkPct, level: darkPct >= 10 ? "Sedang" : "Ringan", note: "Area gelap terdeteksi. Bayangan atau pencahayaan juga dapat memengaruhi hasil." });
        if (!diseaseFindings.length) diseaseFindings.push({ name: "Tidak ada indikasi visual dominan", pct: 0, level: "Rendah", note: "Tidak ditemukan area kuning/cokelat/gelap yang dominan pada ambang analisis ini." });

        const segCanvas = document.createElement("canvas");
        segCanvas.width = width; segCanvas.height = height;
        const segCtx = segCanvas.getContext("2d");
        segCtx.drawImage(img, 0, 0, width, height);
        const maskCanvas = document.createElement("canvas");
        maskCanvas.width = width; maskCanvas.height = height;
        maskCanvas.getContext("2d").putImageData(overlay, 0, 0);
        segCtx.drawImage(maskCanvas, 0, 0);
        return {
            phase, maturity: Number(maturity.toFixed(1)), harvestReady,
            leafWidthPixels: Math.round(leafWidthPxOriginal),
            leafHeightPixels: Math.round(boundsHeightPx / scale),
            leafWidthCm: Number(leafWidthCm.toFixed(2)),
            leafAreaRatio: Number(leafAreaRatio.toFixed(1)),
            greenPct: Number(greenPct.toFixed(1)),
            yellowPct: Number(yellowPct.toFixed(1)),
            brownPct: Number(brownPct.toFixed(1)),
            darkPct: Number(darkPct.toFixed(1)),
            classScores: scores.map(v => Number((v * 100).toFixed(1))),
            diseaseFindings,
            segmentation: segCanvas.toDataURL("image/png"),
            imageWidth: img.naturalWidth, imageHeight: img.naturalHeight,
            mode: "color_segmentation_estimate",
            confidence: null,
            calibrationPxPerCm: CALIBRATION_PX_PER_CM
        };
    });
}
function renderAnalysis(result, imageData, source) {
    const box = el("cnnAnalysisResult");
    if (!box) return;
    const diseases = result.diseaseFindings.map(item => `
        <div class="cnn-result-item">
            <span>${escapeHTML(item.name)} (${item.pct.toFixed(1)}% area • ${escapeHTML(item.level)})</span>
            <strong>${escapeHTML(item.note)}</strong>
        </div>`).join("");
    const classes = [
        ["Masa Pertumbuhan", result.classScores[0]],
        ["Mendekati Panen", result.classScores[1]],
        ["Siap Panen", result.classScores[2]]
    ];
    box.innerHTML = `
      <div class="cnn-result-card">
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px;width:100%;">
          <div><p style="margin:0 0 8px;">Gambar asli</p><img class="cnn-result-image" src="${imageData}" alt="Foto asli daun selada"></div>
          <div><p style="margin:0 0 8px;">Segmentasi daun</p><img class="cnn-result-image" src="${result.segmentation}" alt="Hasil segmentasi warna daun"></div>
        </div>
        <div class="cnn-result-info" style="margin-top:16px;">
          <div class="cnn-result-item"><span>Lebar daun terukur</span><strong>${result.leafWidthCm.toFixed(2)} cm</strong></div>
          <div class="cnn-result-item"><span>Area daun tersegmentasi</span><strong>${result.leafAreaRatio.toFixed(1)}%</strong></div>
          <div class="cnn-result-item"><span>Fase pertumbuhan (estimasi)</span><strong>${escapeHTML(result.phase)}</strong></div>
          <div class="cnn-result-item"><span>Tingkat kematangan (estimasi)</span><strong>${result.maturity.toFixed(1)}%</strong></div>
          <div class="cnn-result-item"><span>Status panen</span><strong>${result.harvestReady ? "SIAP PANEN (indikasi)" : "BELUM SIAP PANEN"}</strong></div>
          <div class="cnn-result-item"><span>Sumber foto</span><strong>${escapeHTML(source)}</strong></div>
          <div class="cnn-result-item"><span>Confidence CNN</span><strong>Tidak tersedia — model terlatih belum dipasang</strong></div>
        </div>
        <div style="margin-top:14px;">
          <h3 style="margin-bottom:10px;">Distribusi estimasi fase</h3>
          ${classes.map(([name, value]) => `<div style="margin:9px 0;"><div style="display:flex;justify-content:space-between;gap:10px;"><span>${name}</span><strong>${value.toFixed(1)}%</strong></div><div style="height:8px;background:rgba(128,128,128,.22);border-radius:20px;overflow:hidden;"><div style="height:100%;width:${value}%;background:var(--primary-color,#8b5cf6);border-radius:20px;"></div></div></div>`).join("")}
        </div>
        <div style="margin-top:16px;">
          <h3 style="margin-bottom:8px;">Deteksi indikasi hama & penyakit</h3>
          ${diseases}
          <p style="font-size:12px;opacity:.75;margin-top:10px;">Analisis berdasarkan warna dan bentuk citra; bukan diagnosis pasti. Bayangan, pencahayaan, varietas, dan latar belakang dapat memengaruhi hasil.</p>
        </div>
        <p style="font-size:12px;opacity:.75;margin-top:12px;">Catatan pengukuran: ${CALIBRATION_PX_PER_CM} piksel = 1 cm (kalibrasi awal). Hasil cm belum akurat secara fisik tanpa objek referensi ukuran pada bidang foto yang sama.</p>
      </div>`;
}
function renderPhotoCard(record) {
    const grid = el("photoResultGrid"), empty = el("emptyPhoto");
    if (!grid) return;
    if (empty) empty.style.display = "none";
    const card = document.createElement("div");
    card.className = "photo-card";
    card.dataset.cnnId = record._id || "";
    const timestamp = record.timestamp ? new Date(record.timestamp).toLocaleString("id-ID") : "--";
    card.innerHTML = `
      <div class="photo-card-image-wrap"><img src="${record.image || ""}" alt="Foto tanaman"></div>
      <div class="photo-info">
        <div class="photo-info-head"><strong>Hasil Analisis Tanaman</strong><span>${timestamp}</span></div>
        <div class="cnn-result-box"><span>FASE PERTUMBUHAN</span><strong>${escapeHTML(record.phase || "--")}</strong><small>Status: ${record.harvestReady ? "Indikasi siap panen" : "Belum siap panen"}</small></div>
        <div class="photo-sensor-mini">
          <div><span>Lebar Daun</span><strong>${record.leafWidthCm ?? "--"} cm</strong></div>
          <div><span>Kematangan</span><strong>${record.maturity ?? "--"}%</strong></div>
        </div>
        <div class="photo-card-footer"><span class="cnn-card-status">Sumber: ${escapeHTML(record.source || "--")}</span></div>
      </div>`;
    grid.prepend(card);
}
async function saveCNNHistory(result, imageData, source) {
    await loadCurrentSensor();
    const record = {
        timestamp: new Date().toISOString(), source, image: imageData,
        mode: result.mode, prediction: result.phase, phase: result.phase,
        confidence: result.confidence, analysisType: "estimasi_pengolahan_citra",
        analysisStatus: "Berhasil", leafWidthPixels: result.leafWidthPixels,
        leafWidthCm: result.leafWidthCm, leafHeightPixels: result.leafHeightPixels,
        leafAreaRatio: result.leafAreaRatio, maturity: result.maturity,
        harvestReady: result.harvestReady, greenPct: result.greenPct,
        yellowPct: result.yellowPct, brownPct: result.brownPct, darkPct: result.darkPct,
        diseaseFindings: result.diseaseFindings,
        temperature: latestSensorData.temperature, humidity: latestSensorData.humidity,
        soil: latestSensorData.soil
    };
    const response = await fetch(CNN_HISTORY_URL, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record)
    });
    if (!response.ok) throw new Error("Gagal menyimpan hasil CNN ke Firebase (HTTP " + response.status + ").");
    const saved = await response.json();
    record._id = saved.name || ("local-" + Date.now());
    return record;
}
async function analyzeAndSave(dataUrl, source) {
    const resultBox = el("cnnAnalysisResult");
    if (resultBox) resultBox.innerHTML = `<div class="empty-photo"><i class="fa-solid fa-spinner fa-spin"></i><p>Menganalisis gambar...</p><span>Segmentasi warna, pengukuran daun, dan estimasi kematangan.</span></div>`;
    try {
        const result = await analyzeImage(dataUrl);
        const compressed = await compressImage(dataUrl);
        renderAnalysis(result, compressed, source);
        const record = await saveCNNHistory(result, compressed, source);
        renderPhotoCard(record);
        if (el("cnnUploadResult")) {
            el("cnnUploadResult").style.display = "block";
            el("cnnUploadResult").textContent = "Analisis berhasil disimpan ke Firebase.";
        }
    } catch (error) {
        console.error(error);
        if (resultBox) resultBox.innerHTML = `<div class="empty-photo"><i class="fa-solid fa-triangle-exclamation"></i><p>Analisis gagal</p><span>${escapeHTML(error.message)}</span></div>`;
    }
}
function initCamera() {
    const input = el("cameraIpInput"), connect = el("connectCameraButton");
    const capture = el("captureButton"), image = el("cameraImage");
    const placeholder = el("cameraPlaceholder");
    if (connect) connect.addEventListener("click", () => {
        cameraIP = (input?.value || "").trim().replace(/\/+$/, "");
        if (!cameraIP) { setStatus("IP belum diisi", false); return; }
        image.src = cameraIP + "/capture?t=" + Date.now();
        image.style.display = "block";
        if (placeholder) placeholder.style.display = "none";
        image.onload = () => setStatus("Kamera terhubung", true);
        image.onerror = () => setStatus("Gagal memuat kamera", false);
    });
    if (capture) capture.addEventListener("click", async () => {
        if (!cameraIP) { setStatus("Hubungkan kamera terlebih dahulu", false); return; }
        try {
            const response = await fetch(cameraIP + "/capture?t=" + Date.now(), { cache: "no-store" });
            if (!response.ok) throw new Error("HTTP " + response.status);
            const blob = await response.blob();
            const reader = new FileReader();
            reader.onload = async () => analyzeAndSave(reader.result, "ESP32-CAM");
            reader.readAsDataURL(blob);
            setStatus("Foto berhasil diambil", true);
        } catch (error) {
            console.error(error); setStatus("Capture gagal / CORS ESP32-CAM", false);
            alert("ESP32-CAM tidak dapat dibaca browser. Periksa IP, endpoint /capture, dan izin CORS.");
        }
    });
}
function initUpload() {
    const input = el("cnnImageInput"), button = el("uploadCnnButton");
    if (!input || !button) return;
    button.addEventListener("click", () => input.click());
    input.addEventListener("change", () => {
        const file = input.files?.[0];
        if (!file) return;
        if (!file.type.startsWith("image/")) { alert("Pilih file gambar JPG atau PNG."); return; }
        const reader = new FileReader();
        reader.onload = () => analyzeAndSave(reader.result, "Upload Foto");
        reader.readAsDataURL(file);
    });
}
async function loadCNNHistory() {
    const grid = el("photoResultGrid");
    if (!grid) return;
    try {
        const response = await fetch(CNN_HISTORY_URL + "?t=" + Date.now(), { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json();
        if (!data) return;
        const rows = Object.entries(data).map(([id, value]) => ({ _id: id, ...(value || {}) }))
            .filter(item => item.image).sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0)).slice(0, 6);
        const empty = el("emptyPhoto");
        if (!rows.length) { if (empty) empty.style.display = "flex"; return; }
        if (empty) empty.style.display = "none";
        rows.forEach(renderPhotoCard);
    } catch (error) { console.error("Gagal mengambil riwayat CNN:", error); }
}
function setDate() {
    const target = el("currentDate");
    if (target) target.textContent = new Date().toLocaleDateString("id-ID", {
        weekday: "long", day: "2-digit", month: "long", year: "numeric"
    });
}
setDate();
loadCurrentSensor();
initCamera();
initUpload();
loadCNNHistory();
