# 🌾 TaniTera

**Platform Matchmaking Rantai Pasok Agrikultur Berbasis Agen AI dengan Skema Bagi Hasil Logistik 50:50 dan Gerbang Persetujuan *Human-in-the-Loop***

TaniTera menghubungkan **Petani** dan **Pengepul** (fokus MVP: Jawa Barat) secara transparan menggunakan Agen AI di sisi *backend*. Agen AI menimbang harga, jarak tempuh, pembagian biaya BBM pulang-pergi 50:50, serta rekam jejak kualitas panen sebelum menerbitkan *Dual Rate Card* untuk disetujui kedua belah pihak.

---

## ✨ Fitur Utama

- **Input Penawaran & Permintaan Terstruktur**
  - **Petani:** Input komoditas, stok (kg), harga jual harapan, lokasi lahan, dan *grade* kualitas panen.
  - **Pengepul:** Input komoditas dicari, kebutuhan (kg), harga beli maksimal, lokasi gudang/pasar, dan syarat kualitas minimal.
- **Agen AI (*Tool Calling & Reasoning*)**
  - Mengambil daftar penawaran aktif dari *database*.
  - Menghitung jarak rute darat pulang-pergi dan membagi biaya BBM **50:50** (50% petani, 50% pengepul) dengan acuan harga BBM atau input manual *fallback*.
  - Membaca riwayat *review* kualitas petani dari transaksi sebelumnya untuk menilai kelayakan pasangan terbaik.
- ***Dual Rate Card* Transparan**
  - **Rate Card Petani:** Menampilkan **Harga Bersih** (harga *deal* kotor dikurangi 50% BBM) beserta alasan pemilihan pasangan dari AI.
  - **Rate Card Pengepul:** Menampilkan **Total Biaya Mendarat** (harga beli ditambah 50% BBM) beserta ringkasan *review* kualitas dan *grade* panen.
- **Gerbang Persetujuan *Human-in-the-Loop* (HITL) & *Fallback***
  - Transaksi ditahan pada status `Menunggu Persetujuan` hingga kedua pihak menekan **Setujui**.
  - Jika salah satu pihak menolak, Agen AI otomatis mencari kandidat alternatif terbaik berikutnya.
- **Eksekusi Final & Siklus *Quality Review***
  - Status terkunci menjadi `Deal`, stok otomatis berkurang, dan jadwal pengiriman diterbitkan.
  - Pengepul wajib mengisi *rating* dan catatan kondisi barang setelah pengiriman untuk memperbarui data historis Agen AI.
- **Portal Admin Pemerintah (*Read-Only*) & Integrasi Telegram**
  - Monitoring rata-rata harga komoditas per wilayah untuk pemangku kepentingan daerah.
  - Pencatatan pemasukan dan pengeluaran harian petani/pengepul melalui Bot Telegram.

---

## 🔄 Alur Kerja Sistem

```text
[1. Input Penawaran] ──▶ [2. Agen AI Backend] ──▶ [3. Dual Rate Card]
 (Petani & Pengepul)      (Rute, BBM 50:50,        (Harga Bersih vs
                           Riwayat Kualitas)        Biaya Mendarat)
                                                          │
                                                          ▼
[5. Deal & Review]   ◀── [4. Gerbang HITL] ◀──────────────┘
 (Stok berkurang,         (Setujui / Tolak)
  Rating pasca-kirim)           │
                                └── Jika Tolak ──▶ Cari Kandidat Berikutnya
