# Deddy Vela Super Terminal

**Versi aktif: `2.25.1`**  
**Repo ini hanya untuk produk Deddy Vela Super Terminal.**  
Nama/produk lama (mis. Pro Market Terminal) dan artefak versi sebelumnya **tidak lagi disimpan** di sini. Satu sumber kebenaran: branch `main` = kode & dokumentasi terkini.

Terminal charting & paper trading profesional (crypto, DEX, forex, emas/komoditas, saham, indeks, makro) dengan:

- Engine chart tunggal **Vela™** (`@luxalgo/vela`)
- 70+ indikator native Vela + 68 indikator kustom Deddy
- Paper trading multi-penyedia; chart menampilkan level order aktif tanpa teks label
- Katalog & pencarian global dari **22 API publik tanpa API key**
- PWA installable (fullscreen / standalone)
- Antarmuka **Liquid Glass Spectrum**: gradasi pearl, ice-blue, dan lavender dengan panel kaca terang di seluruh workspace.
- PWA update: tema terang dipaksakan sebelum mount, pembaruan service worker diperiksa segera setelah startup dan setiap 5 menit saat berjalan.

> Engine chart: **Vela™** oleh LuxAlgo (Apache-2.0). Atribusi di pojok chart — lihat `NOTICE`.

---

## Prinsip repo

| Aturan | Arti |
|--------|------|
| Hanya versi terkini | Tidak ada folder / PDF / branch legacy produk lain |
| Satu identitas | Nama paket & metadata = **Deddy Vela Super Terminal** |
| Cepat & akurat | Artefak berat non-runtime dihapus; overlay & sync di source (bukan patch runtime) |
| Deploy dari `main` | Vercel / Docker / VPS selalu dari commit terbaru di `main` |

---

## Fitur utama

### Chart Vela™
- Workspace lengkap (timeframe, style, indikator, drawing tools, object tree, fullscreen)
- Auto-fit view pada ganti aset / timeframe / resize
- Overlay paper trading (`deddy.orders`):
  - Order **open**: ENTRY / TP / SL / LIQ
  - Order **closed**: tidak digambar pada chart; riwayat tetap tersimpan di History Trade

### Unified Indicator Library
- Satu katalog indikator terpadu untuk overlay dan panel, dengan pengaturan terpusat.
- 68 kustom Deddy di `src/vela/classicIndicators.ts` (Support & Resistance 10 zona, TRM Array, Squeeze, VWAP, dll.)
- Plus indikator native Vela

### 22 API publik (tanpa key)
- Crypto: Binance Spot & Futures, Gate, OKX, Bybit, KuCoin, Kraken, Coinbase, Bitfinex, Bitget, MEXC, Poloniex, Crypto.com
- Multi-aset: biquote, Yahoo Finance
- DEX / agregator: GeckoTerminal, DexPaprika, CoinPaprika, CoinGecko
- FX / makro: Frankfurter, Bank of Canada, World Bank, fawazahmed0 Currency CDN

### Paper trading
- Margin, leverage, TP/SL, likuidasi, multi-posisi
- Riwayat closed trade tersimpan lokal + divisualisasikan di chart

### PWA
- Web Portal (browser) vs Standalone Gate (app terpasang)
- Ikon digenerate otomatis saat `prebuild` dari `public/icon.svg`

---

## Struktur (ringkas)

```text
.
├── src/App.tsx, src/app/, src/components/, src/vela/, src/services/
├── server.ts + server/*.mjs          # Express + proxy (Docker/VPS)
├── api/                              # Serverless proxy (Vercel)
├── scripts/                          # icons, verify-api-sync, market-gates
├── vercel.json, Dockerfile, NOTICE
└── package.json                      # name: deddy-vela-super-terminal @ 2.21.0
```

---

## Lokal

```bash
npm install
npm run dev          # http://localhost:3000
npm run build && NODE_ENV=production npm run start
npm run lint
```

## Deploy

**Vercel (disarankan):** hubungkan repo ini, branch `main`, framework Vite. Region function: `sin1` (lihat `vercel.json`).

**Docker:**

```bash
docker build -t deddy-vela-super-terminal .
docker run -p 3000:3000 -e NODE_ENV=production deddy-vela-super-terminal
```

**Verifikasi API dan stress test:**

```bash
# Default memakai deployment production aktif.
npm run test:api-sync
npm run test:api-stress

# Override target tanpa mengubah source.
VERCEL_BASE_URL=https://<your-deployment> npm run test:api-sync
node scripts/verify-api-sync.mjs --base https://<your-deployment> --mode quick
```

---

## Lisensi & atribusi

Kode aplikasi: milik pemilik repo.  
Vela™ (`@luxalgo/vela`): Apache-2.0 — LuxAlgo. Detail di `NOTICE`.
