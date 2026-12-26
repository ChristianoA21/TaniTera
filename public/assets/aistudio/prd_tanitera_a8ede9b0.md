# Product Requirements Document (PRD): TaniTera

> **Catatan Penting Desain & UI/UX:**
> **JANGAN mengubah tampilan/layout antarmuka (UI/UX) yang sudah ada secara drastis.** Desain, skema warna, navigasi, dan struktur visual saat ini sudah sesuai/pas. Pembaruan hanya berfokus pada penyesuaian cakupan data, penambahan peran/akun demo, fungsionalitas Chat AI + integrasi Telegram, serta logika pengaturan harga BBM.

---

## 1. Ringkasan & Batasan Produk
* **Nama Produk:** TaniTera
* **Tujuan:** Platform *matchmaking* agrikultur berbasis Agen AI yang menghubungkan petani dan pengepul dengan perhitungan ongkos logistik yang adil, serta dilengkapi analisis harga pasar dan pencatatan keuangan berbasis AI.
* **Cakupan Wilayah (Regional Scope):** Untuk versi saat ini (MVP), jangkauan lokasi aplikasi dibatasi **khusus wilayah Provinsi Jawa Barat** (validasi input lokasi, peta rute, dan referensi harga pasar hanya mencakup kota/kabupaten di Jawa Barat).

---

## 2. Peran Pengguna & Akun Demo (3 Role Portal)
Sistem memiliki 3 jenis akun terpisah dengan hak akses (*Role-Based Access Control*) yang berbeda:

| Role | Hak Akses Utama | Batasan | Email Demo | Password Demo |
| :--- | :--- | :--- | :--- | :--- |
| **Petani** | Input stok panen, terima/tolak *deal*, akses Chat AI (rekomendasi harga & catat keuangan), ulasan pasca-pengiriman. | Tidak dapat melihat data transaksi privat petani lain atau dashboard Admin. | `petani@tanitera.id` | `demo123` |
| **Pengepul** | Input permintaan komoditas, terima/tolak *deal*, akses Chat AI (komparasi harga historis, *timing* beli, & catat pengeluaran), ulasan pasca-pengiriman. | Tidak dapat mengubah harga jual petani lain atau mengakses dashboard Admin. | `pengepul@tanitera.id` | `demo123` |
| **Admin Master** *(Pemerintah Setempat)* | Melihat dashboard analitik agregat seluruh transaksi di Jawa Barat, memantau rata-rata harga petani per komoditas/daerah, dan tren pasokan. | **Read-Only.** Tidak dapat membuat listing, melakukan negosiasi, atau mengeksekusi transaksi apa pun. | `admin@tanitera.id` | `demo123` |

* **Catatan Implementasi:** Sediakan opsi/tombol **"Login Cepat Demo"** di halaman login untuk ketiga role tersebut agar mudah diuji.

---

## 3. Alur Inti Matchmaking (5 Tahap)
1. **Input Data:** Petani dan pengepul memasukkan komoditas, jumlah stok/permintaan (kg), harga, lokasi (area Jawa Barat), dan standar kualitas.
2. **Pencarian & Kalkulasi AI:** Agen AI mencari *listing* aktif, menghitung jarak rute pulang-pergi (PP), membagi biaya BBM **50:50** antara petani dan pengepul, serta mempertimbangkan riwayat ulasan kualitas.
3. **Penerbitan Rate Card Terpisah:**
   * *Farmer Net-Price Rate Card:* Harga bersih yang diterima petani setelah dipotong 50% porsi BBM.
   * *Collector Landed-Cost Rate Card:* Total biaya akhir yang dibayar pengepul (harga komoditas + 50% porsi BBM).
4. **Human-in-the-Loop Approval:** Sistem menunggu persetujuan kedua belah pihak. Jika salah satu menolak atau *timeout*, Agen AI menawarkan kandidat alternatif terbaik berikutnya.
5. **Eksekusi & Ulasan:** Penguncian *deal*, pembaruan sisa stok otomatis, penjadwalan pengiriman, dan pengumpulan ulasan kualitas pasca-pengiriman.

---

## 4. Fitur Asisten Chat AI Keuangan & Harga (+ Integrasi Telegram)
Menambahkan antarmuka **Chat AI** yang terintegrasi dengan riwayat transaksi pengguna (serta dapat dihubungkan ke **Bot Telegram** untuk pencatatan cepat).

### A. Untuk Pengepul
* **Komparasi Harga Historis:** Membandingkan harga masing-masing komoditas saat ini terhadap riwayat transaksi sebelumnya milik pengepul (misalnya: menandai bahwa harga saat ini adalah harga yang paling murah dibanding pembelian sebelumnya).
* **Analisis Waktu Pembelian (*Buying Timing*):** Menganalisis dan merekomendasikan waktu yang pas untuk pembelian komoditas berdasarkan rata-rata harga pasar yang diberikan oleh petani (per **1 kg**).
* **Pencatatan Pengeluaran Bulanan:** Merekap dan mencatat pengeluaran tiap bulannya yang dilakukan oleh pengepul, baik melalui chat aplikasi maupun via **Telegram**.

### B. Untuk Petani
* **Rekomendasi Harga Jual (*Fair Pricing*):** Memberikan analisis untuk harga akomodasi/jual yang ingin ditetapkan petani berdasarkan:
  1. Modal tanam/operasional.
  2. Waktu panen.
  3. Rata-rata harga pasar saat ini (wilayah Jawa Barat).
  *Tujuan:* Petani tahu persis bahwa harga yang diberikan tidak terlalu murah dan tidak terlalu mahal.
* **Pencatatan Pemasukan & Pengeluaran:** Membantu mencatat pemasukan dan pengeluaran yang dilakukan oleh petani, baik melalui chat aplikasi maupun via **Telegram**.

### C. Integrasi Telegram (Alur Konsep)
* Pengguna dapat menautkan akun TaniTera ke Bot Telegram menggunakan kode tautan unik (*account linking*).
* Pesan masuk (misalnya: *"Beli pupuk 150rb"* atau *"Jual cabai 50kg total 1.5jt"*) diproses oleh AI untuk ekstraksi nominal, kategori, jenis arus kas (pemasukan/pengeluaran), dan tanggal, lalu disinkronkan ke database aplikasi web.

---

## 5. Pengaturan Harga BBM (Logistik)
Perhitungan ongkos kirim pulang-pergi (dibagi 50:50) menggunakan acuan harga BBM per liter dengan mekanisme dua lapis:
1. **Sumber Utama (Otomatis):** Berdasarkan data akurat dari **BUMN Pertamina** untuk wilayah Jawa Barat (misalnya Pertalite, Pertamax, Bio Solar, atau Dexlite).
2. **Fallback (Input Manual):** Jika integrasi data otomatis Pertamina tidak tersedia atau belum diperbarui, pengguna diizinkan untuk menginputkan/mengubah harga BBM per liter secara manual sebelum kalkulasi *rate card* dijalankan.

---

## 6. Instruksi Eksekusi untuk AI Studio
Saat memproses pembaruan kode dari PRD ini:
1. **Pertahankan UI/UX:** Jangan merombak layout, tema warna, komponen kartu, atau alur visual yang sudah berjalan baik.
2. **Fokus Perubahan:** Terapkan pembatasan wilayah Jawa Barat, siapkan 3 role login beserta akun demo (terutama *read-only* untuk Admin Master), tambahkan modul Chat AI sesuai kebutuhan masing-masing role (dengan kesiapan integrasi/webhook Telegram), dan tambahkan opsi fallback input manual pada pengaturan harga BBM Pertamina.