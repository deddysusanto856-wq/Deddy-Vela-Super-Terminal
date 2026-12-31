# Deddy Vela Super Terminal

Versi: 2.25.1  
Domain utama: https://deddy-vela-super-terminal-iota.vercel.app  
Sumber proyek resmi: branch main pada repositori ini.

Terminal terpadu untuk pemantauan pasar dan pengelolaan workspace trading, dengan antarmuka **Bright Liquid Glass**.

## Fitur utama

- Chart dan workspace multi-aset.
- Kumpulan indikator dan alat visual.
- Simulasi trading, pengelolaan order, serta riwayat aktivitas.
- Pencarian aset, watchlist, dan pemantauan data pasar.
- Pengaturan akun dan penyimpanan workspace.
- Dukungan aplikasi web yang dapat dipasang (PWA).
- Tata letak adaptif untuk desktop, tablet, dan ponsel.

Deskripsi fitur sengaja disajikan pada tingkat umum. Detail implementasi dan komponen internal tidak dipublikasikan melalui dokumentasi ini.

## Sumber perubahan dan validasi

- GitHub adalah sumber utama untuk seluruh kode, aset, konfigurasi, dan dokumentasi proyek.
- Semua perubahan proyek dicatat melalui commit pada repositori; branch main adalah versi acuan.
- Vercel digunakan untuk build, preview, dan verifikasi hasil dari commit GitHub. Perubahan source tidak dilakukan langsung di Vercel.
- Domain utama proyek dipertahankan pada alamat yang tercantum di bagian atas.

Data akun dan aktivitas runtime pengguna tidak disimpan sebagai berkas repositori. Data tersebut tetap mengikuti mekanisme penyimpanan aplikasi agar tidak mencampurkan data privat ke source control.

## Menjalankan proyek

Perintah: npm install, npm run dev, npm run lint, dan npm run build.

## Pembaruan terakhir

- Penyempurnaan konsistensi tampilan Bright Liquid Glass pada shell, panel, kontrol, dan overlay.
- Dokumentasi diringkas agar hanya menampilkan gambaran fitur utama.
- Interval pemeriksaan pembaruan PWA diselaraskan dengan implementasi.
- Validasi perubahan dilakukan dari preview yang dibangun berdasarkan branch GitHub.
