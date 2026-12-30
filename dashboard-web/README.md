# Dashboard web MacroAI

Halaman statis yang menjelaskan project ini ke orang yang belum pernah melihatnya: hasil backtest, simulator aturan, dua rilis yang tercatat, jadwal, status, dan batasnya. Bahasa halaman: Indonesia, mengikuti `dashboard.py`.

Ini pelengkap, bukan pengganti `dashboard.py`. Streamlit adalah alat kerja yang butuh server dan kunci API. Halaman ini bisa dibuka siapa saja tanpa keduanya.

## Cara membuka

Buka `index.html` langsung di browser. Tidak ada proses build dan tidak ada paket yang perlu dipasang.

## Cara memperbarui data

```bash
python dashboard-web/build_data.py   # menulis ulang data.js, jalankan dari folder utama repo
```

| Bagian halaman | Sumber |
|---|---|
| Akurasi arah dan besar gerak | `data/calibration.json` |
| Dua rilis yang tercatat | `data/live_events.jsonl` |
| Batas angka di simulator | `INDICATOR_TABLE` di `src/rule_engine.py` |
| Jadwal | `effective_schedule()` di `src/calendar.py` |

## Isi folder

| File | Isi |
|---|---|
| `index.html` | Teks dan kerangka halaman |
| `style.css` | Warna, huruf, tata letak, mode terang dan gelap |
| `app.js` | Menggambar grafik dan menjalankan simulator |
| `data.js` | Dibuat otomatis, jangan disunting tangan |
| `build_data.py` | Pembuat `data.js` |

## Yang perlu diingat saat melanjutkan

1. `verdictFor()` di `app.js` adalah salinan `get_verdict()` di `src/rule_engine.py`. Kalau aturannya berubah, ubah keduanya. Batas angkanya ikut otomatis lewat `data.js`.
2. Teks di `index.html` ditulis tangan. Periksa lagi setelah data berubah, terutama jumlah tes, bagian "Belum ada", dan kalimat "Dua rilis yang sempat tercatat".
3. Jangan sebut pembandingnya "consensus". Yang dipakai adalah angka rilis sebelumnya.
4. Repo ini publik. Jangan masukkan chat ID, kunci API, atau isi `.env` ke `data.js`.
