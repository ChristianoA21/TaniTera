# Product Requirements Document (PRD)
**Nama Proyek:** Sistem Matchmaking & Negosiasi Komoditas Agrikultur Berbasis Agen AI  
**Versi Dokumen:** 1.0  
**Tanggal:** 16 Desember 2026  
**Status:** Draft untuk Pengembangan  

---

## 1. Ringkasan Eksekutif (Executive Summary)
Platform ini adalah sistem perantara (*matchmaking*) cerdas yang menghubungkan petani dan pengepul komoditas pertanian secara langsung menggunakan **Agen AI Otonom (dengan kapabilitas *Tool Calling* & *Reasoning*)**. 

Sistem ini memecahkan masalah ketidaktransparanan harga, inefisiensi biaya logistik, dan asimetri informasi kualitas hasil panen. Agen AI bertugas mencocokkan penawaran dan permintaan secara optimal dengan memperhitungkan jarak tempuh, pembagian biaya bahan bakar (50:50), serta rekam jejak kualitas historis petani, sebelum akhirnya menyerahkan keputusan final kepada kedua belah pihak melalui mekanisme *Human-in-the-Loop* (HITL).

---

## 2. Tujuan Produk & Metrik Keberhasilan
### 2.1 Tujuan Utama
1. **Optimalisasi Harga Bersih Petani:** Memastikan petani mendapatkan harga bersih tertinggi setelah dikurangi biaya logistik yang adil.
2. **Transparansi Biaya Mendarat (*Landed Cost*):** Memberikan kepastian total biaya bagi pengepul termasuk ongkos kirim dan jaminan kualitas.
3. **Otomatisasi Pencocokan Cerdas:** Mengurangi waktu negosiasi manual melalui kalkulasi rute dan evaluasi kualitas berbasis AI.
4. **Akuntabilitas Kualitas Berkelanjutan:** Membangun sistem reputasi berbasis data riil pasca-pengiriman.

### 2.2 Key Performance Indicators (KPIs)
* **Match Acceptance Rate:** $\ge 75\%$ penawaran *Rate Card* disetujui oleh kedua belah pihak pada percobaan pertama atau kedua.
* **Time-to-Deal:** Waktu rata-rata dari input penawaran hingga status *Deal* kurang dari 2 jam.
* **Review Completion Rate:** $100\%$ transaksi selesai memiliki ulasan kualitas dari pengepul sebelum pengepul dapat membuat permintaan baru.

---

## 3. Persona Pengguna (User Personas)
1. **Petani (Produsen):** Ingin menjual hasil panen dengan harga bersih terbaik tanpa dipusingkan oleh perhitungan biaya logistik yang rumit.
2. **Pengepul (Pembeli):** Membutuhkan pasokan komoditas dengan kualitas yang konsisten dan kalkulasi total biaya akhir (*landed cost*) yang jelas hingga sampai ke gudang/pasar.
3. **Agen AI (Sistem Backend):** Bertindak sebagai pialang (*broker*) digital yang objektif, melakukan kalkulasi logistik, mengevaluasi reputasi, dan menyusun kesepakatan.

---

## 4. Alur Kerja Sistem & Persyaratan Fungsional (Functional Requirements)

### Tahap 1: Input Penawaran & Permintaan
Sistem harus menyediakan antarmuka formulir bagi Petani dan Pengepul untuk memasukkan data ke dalam database penawaran aktif.

* **FR-1.1 (Input Petani):** Sistem harus menerima dan memvalidasi input berikut:
  * Jenis Komoditas (contoh: Cabai Merah, Jagung, Bawang Merah).
  * Jumlah Stok tersedia dalam satuan kilogram ($\text{kg}$).
  * Harga Jual Harapan per $\text{kg}$ (IDR).
  * Lokasi Lahan (koordinat GPS / titik peta).
  * Grade Kualitas Panen (contoh: Grade A, B, C).
* **FR-1.2 (Input Pengepul):** Sistem harus menerima dan memvalidasi input berikut:
  * Jenis Komoditas yang dicari.
  * Jumlah Kebutuhan dalam satuan kilogram ($\text{kg}$).
  * Harga Beli Maksimal per $\text{kg}$ (IDR).
  * Lokasi Gudang/Pasar tujuan (koordinat GPS / titik peta).
  * Syarat Kualitas Minimal yang dapat diterima.

---

### Tahap 2: Pemrosesan Agen AI di Backend (*Tool Calling & Reasoning*)
Ketika terdapat data penawaran dan permintaan yang aktif, Agen AI dipicu untuk mencari pasangan transaksi paling optimal.

* **FR-2.1 (Pengambilan Data Aktif):** Agen AI memanggil *tool* database untuk mengambil daftar penawaran petani dan permintaan pengepul yang berstatus `ACTIVE` dengan komoditas yang sesuai.
* **FR-2.2 (Kalkulasi Jarak & Biaya BBM):**
  * Agen memanggil *tool* Routing/Maps API untuk menghitung jarak tempuh rute darat pulang-pergi ($d_{\text{PP}}$) antara Lokasi Lahan Petani dan Lokasi Gudang Pengepul.
  * Agen menghitung total biaya bensin ($C_{\text{BBM}}$) berdasarkan jarak $d_{\text{PP}}$ dan parameter konsumsi/harga BBM standar.
  * Biaya BBM dibagi rata 50:50:
    $$C_{\text{Petani}} = 0.5 \times C_{\text{BBM}}$$
    $$C_{\text{Pengepul}} = 0.5 \times C_{\text{BBM}}$$
* **FR-2.3 (Evaluasi Rekam Jejak Kualitas):** Agen memanggil *tool* database riwayat transaksi untuk mengambil *rating* dan catatan ulasan kualitas petani dari transaksi-transaksi sebelumnya.
* **FR-2.4 (Multi-Variable Reasoning):** Agen melakukan penalaran untuk menentukan pasangan terbaik dengan menimbang:
  1. Selisih harga jual harapan vs harga beli maksimal.
  2. Besaran potongan biaya BBM terhadap margin keuntungan bersih petani.
  3. Kecocokan *grade* saat ini dan konsistensi riwayat ulasan kualitas petani dengan syarat minimal pengepul.
  *(Catatan: Agen diizinkan memilih pasangan dengan jarak lebih jauh jika secara matematis menghasilkan Harga Bersih Petani yang lebih tinggi dan memenuhi standar kualitas pengepul).*

---

### Tahap 3: Penerbitan Dual Rate Card
Setelah menemukan kandidat pasangan terbaik, Agen AI menghasilkan dua ringkasan penawaran (*Rate Card*) yang disesuaikan untuk masing-masing pihak.

* **FR-3.1 (Rate Card Petani):** Menampilkan rincian transparan kepada petani yang mencakup:
  * Harga Deal Kotor (Total & per $\text{kg}$).
  * Potongan 50% Biaya Bensin ($C_{\text{Petani}}$).
  * **Harga Bersih Diterima** ($\text{Harga Deal Kotor} - C_{\text{Petani}}$).
  * *AI Reasoning Summary:* Penjelasan singkat mengapa pengepul ini dipilih (misal: *"Meskipun jarak gudang 15 km lebih jauh, pengepul ini berani membeli Rp1.500/kg lebih tinggi sehingga pendapatan bersih Anda lebih besar Rp450.000"*).
* **FR-3.2 (Rate Card Pengepul):** Menampilkan rincian transparan kepada pengepul yang mencakup:
  * Harga Beli Komoditas (Total & per $\text{kg}$).
  * Tambahan 50% Biaya Bensin ($C_{\text{Pengepul}}$).
  * **Total Biaya Mendarat / Landed Cost** ($\text{Harga Beli} + C_{\text{Pengepul}}$).
  * *Quality & Reputation Summary:* Klaim *grade* panen saat ini beserta rangkuman riwayat ulasan kualitas petani dari transaksi terdahulu.

---

### Tahap 4: Gerbang Persetujuan Manusia (*Human-in-the-Loop*)
Agen AI menghentikan proses otomatis dan menunggu validasi dari kedua pengguna.

* **FR-4.1 (Status Penahanan):** Transaksi disimpan dengan status `PENDING_APPROVAL`. Notifikasi dikirimkan ke aplikasi Petani dan Pengepul.
* **FR-4.2 (Aksi Persetujuan):** Kedua belah pihak diberikan tombol aksi **`Setujui`** atau **`Tolak`** pada *Rate Card* masing-masing.
* **FR-4.3 (Auto-Fallback / Re-matching):** Jika salah satu atau kedua pihak menekan **`Tolak`** (atau batas waktu persetujuan habis), sistem membatalkan pasangan tersebut, menandai pasangan sebagai `REJECTED`, dan Agen AI otomatis menjalankan ulang pencarian untuk menawarkan kandidat alternatif terbaik berikutnya tanpa perlu input ulang dari pengguna.

---

### Tahap 5: Eksekusi Final & Review Kualitas
Tahap penyelesaian transaksi setelah kesepakatan tercapai.

* **FR-5.1 (Penguncian Transaksi):** Jika Petani dan Pengepul keduanya menekan **`Setujui`**, status transaksi berubah menjadi `DEAL`.
* **FR-5.2 (Pembaruan Inventaris & Jadwal):**
  * Sistem secara otomatis mengurangi jumlah stok komoditas petani dan kuota kebutuhan pengepul di database sesuai volume transaksi.
  * Sistem menerbitkan jadwal dan instruksi pengiriman kepada kedua belah pihak.
* **FR-5.3 (Wajib Review Pasca-Pengiriman):**
  * Setelah status pengiriman ditandai selesai/sampai di gudang, sistem membuka formulir **Review Kualitas** pada akun Pengepul.
  * Pengepul wajib mengisi *Rating* (skala 1–5) dan *Catatan Kondisi Barang* (misal: tingkat kesegaran, kesesuaian *grade*, susut bobot).
  * Data ulasan langsung disimpan ke profil historis petani di database untuk menjadi referensi *Tool Calling* Agen AI pada siklus transaksi berikutnya.

---

## 5. Arsitektur Data & *Tools* Agen AI (Technical Specs)

### 5.1 Daftar *Tools* yang Dibutuhkan Agen AI
1. `get_active_offers(commodity_type)`: Mengambil daftar stok petani yang tersedia.
2. `get_active_demands(commodity_type)`: Mengambil daftar permintaan pengepul yang aktif.
3. `calculate_route_and_fuel(origin_coords, dest_coords)`: Menghitung jarak rute jalan raya (bukan garis lurus), menghitung jarak pulang-pergi, dan mengonversinya menjadi estimasi biaya BBM dalam Rupiah.
4. `get_farmer_quality_history(farmer_id)`: Mengambil daftar skor *rating* dan teks ulasan kualitas dari transaksi-transaksi petani sebelumnya.
5. `generate_rate_cards(match_data)`: Menyusun struktur JSON terpisah untuk ditampilkan di UI Petani dan UI Pengepul.

### 5.2 Status Siklus Hidup Transaksi (*State Machine*)
`ACTIVE` $\rightarrow$ `MATCHING_IN_PROGRESS` $\rightarrow$ `PENDING_APPROVAL` $\rightarrow$ (`REJECTED` $\rightarrow$ *kembali ke Matching*) / (`DEAL` $\rightarrow$ `IN_TRANSIT` $\rightarrow$ `DELIVERED` $\rightarrow$ `COMPLETED_REVIEWED`).

---

## 6. Persyaratan Non-Fungsional (Non-Functional Requirements)
* **Transparansi & Auditabilitas:** Setiap keputusan *matchmaking* oleh Agen AI harus menyimpan *log reasoning* di backend untuk keperluan audit jika terjadi sengketa perhitungan biaya BBM.
* **Keandalan Perhitungan Rute:** API peta harus mendukung rute jalan yang dapat dilalui kendaraan angkut barang (truk ringan/pikap), menghindari rute khusus sepeda motor atau pejalan kaki.
* **Waktu Respons:** Proses *reasoning* Agen AI dan penerbitan *Rate Card* harus selesai dalam waktu maksimal **15 detik** setelah data diproses.
* **Integritas Database:** Pengurangan stok pada tahap `DEAL` harus menggunakan mekanisme *database transaction locking* untuk mencegah *race condition* (stok ganda terjual ke dua pengepul berbeda).

---

## 7. Batasan & Asumsi (Assumptions & Constraints)
* Harga BBM per liter yang digunakan oleh *tool* penghitung biaya bersifat dinamis namun mengacu pada satu standar jenis BBM kendaraan logistik yang dikonfigurasi oleh Admin sistem.
* Sistem pada versi 1.0 ini fokus pada pencocokan *1-to-1* (satu petani ke satu pengepul per transaksi) atau pemenuhan parsial stok petani, belum mencakup penggabungan muatan (*consolidation*) dari banyak petani dalam satu truk.