/*
 * Database Manager - manual history writer.
 * Writes only to /history.json using POST (Firebase generates a unique child key).
 * Never writes to /current.
 */
(() => {
  const DATABASE_URL = "https://selada-a9428-default-rtdb.asia-southeast1.firebasedatabase.app";
  const form = document.getElementById("manualHistoryForm");
  const button = document.getElementById("manualSaveButton");
  const message = document.getElementById("dbMessage");

  const byId = (id) => document.getElementById(id);
  const today = new Date();
  const pad = (value) => String(value).padStart(2, "0");
  byId("manualDate").value = `${today.getFullYear()}-${pad(today.getMonth()+1)}-${pad(today.getDate())}`;
  byId("manualTime").value = `${pad(today.getHours())}:${pad(today.getMinutes())}:${pad(today.getSeconds())}`;

  function showMessage(text, type) {
    message.textContent = text;
    message.className = type || "";
  }

  function validNumber(id, min, max) {
    const value = Number(byId(id).value);
    return Number.isFinite(value) && value >= min && value <= max;
  }

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!form.reportValidity()) return;
    if (!validNumber("manualTemperature", -40, 80) ||
        !validNumber("manualHumidity", 0, 100) ||
        !validNumber("manualSoil", 0, 100) ||
        !validNumber("manualSoilRaw", 0, 4095)) {
      showMessage("Periksa kembali nilai sensor. Ada nilai di luar batas yang diperbolehkan.", "error");
      return;
    }

    const date = byId("manualDate").value;
    const time = byId("manualTime").value;
    const timestamp = `${date}T${time.length === 5 ? time + ":00" : time}+07:00`;
    const record = {
      temperature: Number(byId("manualTemperature").value),
      humidity: Number(byId("manualHumidity").value),
      soil: Number(byId("manualSoil").value),
      soilRaw: Number(byId("manualSoilRaw").value),
      pump: byId("manualPump").value === "true",
      timestamp,
      source: "manual"
    };

    button.disabled = true;
    button.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> MENYIMPAN...';
    showMessage("Mengirim data ke Firebase /history...", "loading");

    try {
      const response = await fetch(`${DATABASE_URL}/history.json`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(record)
      });
      const responseText = await response.text();
      if (!response.ok) throw new Error(`HTTP ${response.status}: ${responseText}`);

      const result = responseText ? JSON.parse(responseText) : {};
      if (!result.name) throw new Error("Firebase tidak mengembalikan ID data.");

      showMessage(`Berhasil! Data manual tersimpan di /history/${result.name}. Node /current tidak diubah.`, "success");
      form.reset();
      byId("manualDate").value = `${today.getFullYear()}-${pad(today.getMonth()+1)}-${pad(today.getDate())}`;
      byId("manualTime").value = `${pad(today.getHours())}:${pad(today.getMinutes())}:${pad(today.getSeconds())}`;
    } catch (error) {
      console.error("Gagal menyimpan data manual:", error);
      showMessage(`Gagal menyimpan data. ${error.message}. Periksa koneksi dan Firebase Rules.`, "error");
    } finally {
      button.disabled = false;
      button.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> SIMPAN KE FIREBASE HISTORY';
    }
  });
})();
