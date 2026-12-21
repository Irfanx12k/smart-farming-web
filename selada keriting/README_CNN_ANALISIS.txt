SMART FARMING - PEMBARUAN FITUR ANALISIS CITRA CNN

File yang diperbarui:
- javascript/cnn.js

Fungsi yang ditambahkan pada halaman cnn.html (tanpa mengubah struktur tema/layout utama):
1. Upload foto atau ambil foto dari ESP32-CAM.
2. Menampilkan gambar asli dan hasil segmentasi warna.
3. Mengukur bounding-box lebar daun dengan kalibrasi awal 40 piksel/cm.
4. Menghitung rasio area daun dan proporsi warna hijau, kuning, cokelat, serta gelap.
5. Menghasilkan estimasi fase pertumbuhan, kematangan, dan status panen.
6. Menampilkan indikasi visual masalah daun berdasarkan warna.
7. Menyimpan hasil analisis dan sensor terkait ke Firebase /cnn_history.
8. Menampilkan maksimal enam riwayat foto seperti sebelumnya.

PENTING:
- Analisis frontend ini mengikuti alur fitur pada website referensi: segmentasi warna/bentuk, pengukuran, estimasi kematangan, dan indikasi visual. Ini bukan model CNN terlatih dan confidence CNN tidak ditampilkan sebagai angka palsu.
- Website referensi yang diperiksa menjelaskan deteksi hama/penyakitnya berbasis analisis warna dan bentuk daun serta merupakan perkiraan awal, bukan diagnosis pasti.
- Folder dataset pada ZIP awal hanya berisi README, tidak berisi gambar pelatihan. File cnn_model.keras juga tidak tersedia. Karena itu model CNN terlatih belum dapat dijalankan.
- Untuk ukuran cm yang akurat, kalibrasi 40 px/cm harus diganti berdasarkan objek referensi dengan ukuran diketahui yang berada pada bidang foto yang sama. Tanpa kalibrasi tersebut, hasil cm hanya estimasi.
- Hasil deteksi warna dipengaruhi cahaya, bayangan, latar belakang, dan kondisi foto. Periksa langsung tanaman sebelum mengambil keputusan.
- Jika ingin prediksi CNN sungguhan, siapkan dataset berlabel yang cukup atau file model .keras/.h5 beserta class_names.json. API opsional sudah ada di cnn_api.py, tetapi modelnya belum disertakan.

Cara menggunakan:
1. Ekstrak ZIP.
2. Buka cnn.html melalui server lokal yang biasa digunakan untuk project.
3. Pilih foto JPG/PNG atau hubungkan ESP32-CAM.
4. Hasil analisis tampil pada bagian Hasil Analisis Tanaman.
