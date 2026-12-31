# Deddy Vela Super Terminal

Versi: 2.25.1  
Domain produksi aktif: https://deddy-vela-super-terminal-iota.vercel.app
Sumber proyek resmi: branch main pada repositori ini.

Terminal terpadu untuk chart multi-aset, indikator, pemantauan pasar, dan pengelolaan simulasi trading. Antarmuka menggunakan desain bawaan **Warm Obsidian & Champagne Amber** dengan permukaan gelap matte dan aksen emas.

## Fitur utama

- Chart dan workspace multi-aset.
- Indikator teknikal dan alat visual.
- Simulasi trading, pengelolaan order, serta riwayat aktivitas.
- Pencarian aset, watchlist, dan pemantauan data pasar.
- Pengaturan akun dan penyimpanan workspace.
- Dukungan aplikasi web yang dapat dipasang (PWA).
- Tata letak adaptif untuk desktop, tablet, dan ponsel.

## Sumber perubahan dan validasi

- GitHub adalah sumber utama untuk kode, aset, konfigurasi, dan dokumentasi proyek.
- Branch main menjadi acuan versi yang digunakan.
- Vercel digunakan untuk build, preview, deployment, dan verifikasi dari commit GitHub.
- `site.config.json` adalah satu-satunya sumber domain produksi.
- Canonical URL, Open Graph, dan default tes API dihasilkan atau dibaca dari konfigurasi yang sama.
- Domain preview atau alamat lokal hanya boleh dipakai melalui override khusus pengujian; tidak mengganti domain canonical produksi.

Data akun dan aktivitas runtime pengguna tetap mengikuti mekanisme penyimpanan aplikasi dan tidak disimpan sebagai berkas repositori.

## Menjalankan proyek

```bash
npm install
npm run dev
npm run lint
npm run test:site-domain
npm run build
```

## Pembaruan terakhir

- Desain antarmuka dikembalikan ke tema bawaan Warm Obsidian & Champagne Amber.
- Metadata web dan warna PWA diselaraskan dengan tema gelap.
- Domain produksi dipusatkan dalam `site.config.json` dan diperiksa otomatis terhadap seluruh file repo.
- URL canonical dan Open Graph diinjeksi saat build dari konfigurasi domain yang sama.
- Layar pemuatan awal diselaraskan dengan tema gelap bawaan.
