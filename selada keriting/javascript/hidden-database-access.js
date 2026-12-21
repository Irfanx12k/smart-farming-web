/*
 * Akses tersembunyi Database Manager:
 * klik tulisan "Sistem Aktif" sebanyak 5 kali dalam 4 detik.
 * Ini hanya menyembunyikan menu dari navigasi biasa, bukan pengamanan database.
 */
(() => {
    const trigger = document.getElementById("hiddenDatabaseTrigger");
    if (!trigger) return;

    let clicks = 0;
    let resetTimer;

    trigger.style.cursor = "default";
    trigger.addEventListener("click", () => {
        clicks += 1;
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => { clicks = 0; }, 4000);

        if (clicks >= 5) {
            clicks = 0;
            window.location.href = "database-manager.html";
        }
    });
})();
