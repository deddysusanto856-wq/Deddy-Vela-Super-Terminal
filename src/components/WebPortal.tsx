import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CandlestickChart,
  Database,
  Download,
  Gauge,
  HardDrive,
  Layers,
  Menu,
  MonitorSmartphone,
  PenTool,
  Search,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { SplashGlobe3D } from './SplashGlobe3D';
import { PWAInstallModal } from './PWAInstallModal';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  BINANCE_OVERVIEW_META,
  FIN_SOURCES,
  GROUP_LABELS,
  type FinGroup,
} from '../services/financialSources';
import type { VolumeType } from '../types/market';

export type PortalView = 'home' | 'engine' | 'providers' | 'features' | 'deploy';

export interface WebPortalProps {
  onEnterTerminal: () => void;
}

const NAV_ITEMS: ReadonlyArray<{ id: PortalView; label: string }> = [
  { id: 'home', label: 'Dasbor' },
  { id: 'engine', label: 'Engine' },
  { id: 'providers', label: 'Data API' },
  { id: 'features', label: 'Fitur' },
  { id: 'deploy', label: 'Panduan' },
];

const VOLUME_SHORT: Record<VolumeType, string> = {
  base_trade: 'Volume base',
  quote_trade: 'Volume quote',
  tick_count: 'Tick volume',
  none: 'Seri harga',
};

const ACTIVE_SOURCES = FIN_SOURCES.filter((s) => s.chartable);
const TOTAL_API_COUNT = ACTIVE_SOURCES.length + 1;

const ALL_PROVIDER_CARDS = [
  {
    id: 'binance' as const,
    label: BINANCE_OVERVIEW_META.label,
    group: 'exchange' as FinGroup,
    accessLabel: BINANCE_OVERVIEW_META.accessLabel,
    volumeType: BINANCE_OVERVIEW_META.volumeType,
    badge: '#EAB354',
    rateLimit: BINANCE_OVERVIEW_META.rateLimit,
    nativeCount: BINANCE_OVERVIEW_META.nativeTimeframes.length,
    subMin: true,
    caveat: BINANCE_OVERVIEW_META.caveat,
    attribution: BINANCE_OVERVIEW_META.attribution,
  },
  ...ACTIVE_SOURCES.map((s) => ({
    id: s.id,
    label: s.label,
    group: s.group,
    accessLabel: s.accessLabel,
    volumeType: s.volumeType,
    badge: s.badge,
    rateLimit: s.rateLimit,
    nativeCount: s.nativeTimeframes.length,
    subMin: s.supportsSubMinuteAgg,
    caveat: s.caveat,
    attribution: s.attribution,
  })),
];

const PROVIDER_FILTERS: ReadonlyArray<{ id: 'all' | FinGroup; label: string }> = [
  { id: 'all', label: `Semua (${TOTAL_API_COUNT})` },
  { id: 'exchange', label: 'Bursa Crypto' },
  { id: 'multi-asset', label: 'Multi-Aset' },
  { id: 'dex', label: 'DEX Pools' },
  { id: 'crypto-agg', label: 'Agregator' },
  { id: 'fx', label: 'FX & Referensi' },
  { id: 'macro', label: 'Makro' },
];

/**
 * WebPortal — tampilan awal versi browser web.
 *
 * Hanya memiliki SATU gerbang masuk ke terminal (tombol utama pada header).
 * Seluruh halaman lain (Dasbor, Engine, Data API, Fitur, Panduan/PWA/Deploy)
 * murni berupa informasi bacaan tanpa navigasi masuk ke terminal.
 */
export const WebPortal: React.FC<WebPortalProps> = ({ onEnterTerminal }) => {
  const [view, setView] = useState<PortalView>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [providerFilter, setProviderFilter] = useState<'all' | FinGroup>('all');
  const [installModalOpen, setInstallModalOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pwa = usePWAInstall();

  const navigate = (next: PortalView) => {
    setView(next);
    setMobileMenuOpen(false);
    scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const filteredProviders = useMemo(() => {
    if (providerFilter === 'all') return ALL_PROVIDER_CARDS;
    return ALL_PROVIDER_CARDS.filter((p) => p.group === providerFilter);
  }, [providerFilter]);

  const groupCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of ALL_PROVIDER_CARDS) {
      counts[p.group] = (counts[p.group] ?? 0) + 1;
    }
    return counts;
  }, []);

  return (
    <div
      className="fixed inset-0 flex flex-col bg-[#09090B] text-[#F2F0EB]"
      data-app-gate="portal"
      data-web-portal={view}
    >
      {/* Top Bar — 3 zones: wordmark | nav | primary CTA */}
      <header className="sticky top-0 z-30 shrink-0 border-b border-white/[0.08] bg-[#0B0B0D]/92 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex shrink-0 items-center gap-2.5 whitespace-nowrap text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB354]"
            aria-label="Kembali ke Dasbor Deddy Vela"
          >
            <img
              src="/icon.svg"
              alt=""
              width={28}
              height={28}
              className="h-7 w-7 shrink-0 rounded-lg border border-[#EAB354]/30"
            />
            <span className="text-[15px] font-bold tracking-[-0.02em] text-[#F2F0EB]">
              Deddy <span className="font-medium text-[#F5C970]">Vela</span>
            </span>
          </button>

          {/* Zone 2: Single-line navigation (desktop) */}
          <nav className="hidden items-center gap-1 md:flex" aria-label="Navigasi informasi projek">
            {NAV_ITEMS.map((item) => {
              const active = view === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`relative shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                    active
                      ? 'text-[#F5C970]'
                      : 'text-[#A8A29E] hover:bg-white/[0.04] hover:text-[#F2F0EB]'
                  }`}
                >
                  {item.label}
                  {active && (
                    <span
                      className="absolute inset-x-3 -bottom-[13px] h-[2px] bg-[#EAB354]"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single primary CTA + mobile drawer toggle */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onEnterTerminal}
              data-portal-enter
              data-splash-enter
              className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#F5C970]/45 bg-[#EAB354] px-3.5 sm:px-4 text-[13px] font-bold text-[#0B0B0D] transition hover:bg-[#F5C970] active:scale-[0.98]"
            >
              <span className="hidden sm:inline">Masuk ke Terminal</span>
              <span className="sm:hidden">Terminal</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
              aria-expanded={mobileMenuOpen}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/[0.1] bg-[#141418] text-[#D7D3CA] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Mobile navigation sheet */}
        {mobileMenuOpen && (
          <nav
            className="border-t border-white/[0.08] bg-[#0F0F12] px-4 py-3 md:hidden"
            aria-label="Navigasi seluler"
          >
            <div className="grid grid-cols-2 gap-1.5">
              {NAV_ITEMS.map((item) => {
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    className={`min-h-[40px] rounded-lg px-3 text-left text-[13px] font-medium transition-colors ${
                      active
                        ? 'bg-[#D99B38]/15 text-[#F5C970] border border-[#EAB354]/35'
                        : 'text-[#C9C4BA] hover:bg-white/[0.05] border border-transparent'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </nav>
        )}
      </header>

      {/* Scrollable Portal Canvas */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto overflow-x-hidden">
        {view === 'home' && (
          <div>
            {/* Hero Section with integrated interactive globe */}
            <section className="relative overflow-hidden border-b border-white/[0.08]">
              <div className="pointer-events-none absolute inset-0 lg:left-[38%]">
                <SplashGlobe3D compact={false} />
              </div>
              <div
                className="pointer-events-none absolute inset-0"
                aria-hidden="true"
                style={{
                  background:
                    'linear-gradient(90deg, rgba(9,9,11,0.96) 0%, rgba(9,9,11,0.88) 48%, rgba(9,9,11,0.34) 100%), linear-gradient(180deg, rgba(9,9,11,0.22) 0%, transparent 45%, rgba(9,9,11,0.95) 100%)',
                }}
              />

              <div className="relative z-10 mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16 lg:py-24">
                <div className="max-w-2xl">
                  <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-[#EAB354]">
                    Deddy Super Terminal · v2.25.3 · Portal Web
                  </div>

                  <h1
                    className="mt-4 text-[clamp(38px,6.2vw,68px)] font-light leading-[1.03] tracking-[-0.025em] text-[#F2F0EB]"
                    style={{ fontFamily: "'Fraunces', var(--font-sans)" }}
                  >
                    Analisis pasar <em className="font-normal italic text-[#F5C970]">presisi</em>{' '}
                    dari satu ruang kerja.
                  </h1>

                  <p className="mt-5 max-w-[54ch] text-[15px] leading-[1.7] text-[#C9C4BA] sm:text-base">
                    Terminal charting lintas pasar berbasis engine Vela™ yang menghubungkan{' '}
                    {TOTAL_API_COUNT} penyedia data publik tanpa kunci API — crypto, DEX, forex,
                    komoditas, saham global, hingga indikator makro dalam satu antarmuka lokal yang
                    cepat dan rapi.
                  </p>

                  {!pwa.isInstalled && (
                    <div className="mt-7">
                      <button
                        type="button"
                        onClick={() => setInstallModalOpen(true)}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/[0.14] bg-[#141418]/90 px-5 text-sm font-semibold text-[#F2F0EB] transition hover:border-[#EAB354]/45 hover:bg-[#1C1C22]"
                      >
                        <Download className="h-4 w-4 text-[#EAB354]" aria-hidden="true" />
                        <span>Pasang Web App</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Quiet Fact Strip (no pills, no fake telemetry) */}
            <section className="border-b border-white/[0.08] bg-[#0D0D10]">
              <div className="mx-auto grid max-w-6xl grid-cols-2 divide-y divide-white/[0.06] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                <div className="px-4 py-5 sm:px-6">
                  <div className="font-mono text-2xl font-bold tabular-nums text-[#F5C970]">
                    {TOTAL_API_COUNT}
                  </div>
                  <div className="mt-1 text-xs text-[#A8A29E]">Penyedia data publik tanpa key</div>
                </div>
                <div className="px-4 py-5 sm:px-6">
                  <div className="font-mono text-2xl font-bold tabular-nums text-[#F2F0EB]">
                    68 + 70
                  </div>
                  <div className="mt-1 text-xs text-[#A8A29E]">Indikator kustom &amp; bawaan Vela</div>
                </div>
                <div className="px-4 py-5 sm:px-6">
                  <div className="font-mono text-2xl font-bold tabular-nums text-[#F2F0EB]">
                    30
                  </div>
                  <div className="mt-1 text-xs text-[#A8A29E]">Pilihan timeframe (1s – 1Y)</div>
                </div>
                <div className="px-4 py-5 sm:px-6">
                  <div className="font-mono text-2xl font-bold tabular-nums text-[#F2F0EB]">
                    100%
                  </div>
                  <div className="mt-1 text-xs text-[#A8A29E]">Lokal di perangkat &amp; siap PWA</div>
                </div>
              </div>
            </section>

            {/* Dashboard Gates to Read Project Information */}
            <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
              <div className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
                <div>
                  <div className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#EAB354]">
                    Dasbor Informasi Projek
                  </div>
                  <h2
                    className="mt-1.5 text-2xl font-normal tracking-[-0.02em] text-[#F2F0EB] sm:text-3xl"
                    style={{ fontFamily: "'Fraunces', var(--font-sans)" }}
                  >
                    Pelajari arsitektur &amp; kemampuan terminal
                  </h2>
                </div>
                <p className="max-w-sm text-xs leading-relaxed text-[#A8A29E]">
                  Pilih gerbang di bawah untuk membaca rincian teknis, daftar penyedia API, fitur
                  analitik, maupun panduan pemasangan aplikasi.
                </p>
              </div>

              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
                <button
                  type="button"
                  onClick={() => navigate('engine')}
                  data-portal-gate="engine"
                  className="group flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#121215] p-6 text-left transition hover:border-[#EAB354]/45 hover:bg-[#16161B]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <CandlestickChart className="h-5 w-5 text-[#EAB354]" aria-hidden="true" />
                      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#78716C]">
                        01 · Arsitektur
                      </span>
                    </div>
                    <h3 className="mt-4 text-lg font-bold tracking-[-0.015em] text-[#F2F0EB]">
                      Engine Chart Vela™
                    </h3>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-[#A8A29E]">
                      Kanvas tunggal 60 fps dengan auto-fit rapi di setiap perangkat, alat gambar
                      lengkap, kustomisasi warna candle, garis likuidasi putus-putus, dan label order
                      di sebelah kanan candle terakhir.
                    </p>
                  </div>
                  <div className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#F5C970]">
                    <span>Baca arsitektur engine</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('providers')}
                  data-portal-gate="providers"
                  className="group flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#121215] p-6 text-left transition hover:border-[#EAB354]/45 hover:bg-[#16161B]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <Database className="h-5 w-5 text-[#EAB354]" aria-hidden="true" />
                      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#78716C]">
                        02 · Sumber Data
                      </span>
                    </div>
                    <h3 className="mt-4 text-lg font-bold tracking-[-0.015em] text-[#F2F0EB]">
                      Direktori {TOTAL_API_COUNT} Penyedia API Publik
                    </h3>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-[#A8A29E]">
                      Daftar lengkap 12 bursa crypto, 2 sumber multi-aset (FX/emas/saham), 4 DEX &amp;
                      agregator, serta 4 referensi makro — lengkap dengan catatan limitasi, cakupan
                      timeframe, dan keterangan sumber data.
                    </p>
                  </div>
                  <div className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#F5C970]">
                    <span>Jelajahi direktori API</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('features')}
                  data-portal-gate="features"
                  className="group flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#121215] p-6 text-left transition hover:border-[#EAB354]/45 hover:bg-[#16161B]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <Gauge className="h-5 w-5 text-[#EAB354]" aria-hidden="true" />
                      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#78716C]">
                        03 · Analitik &amp; Trading
                      </span>
                    </div>
                    <h3 className="mt-4 text-lg font-bold tracking-[-0.015em] text-[#F2F0EB]">
                      Indikator &amp; Paper Trading
                    </h3>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-[#A8A29E]">
                      Support and Resistance (10 zona dari 500 candle), TRM Array HD tanpa sinyal
                      teks, pustaka klasik lengkap, logo aset asli dari API, serta simulasi trading
                      multi-penyedia dengan TP/SL/likuidasi.
                    </p>
                  </div>
                  <div className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#F5C970]">
                    <span>Lihat detail fitur</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('deploy')}
                  data-portal-gate="deploy"
                  className="group flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#121215] p-6 text-left transition hover:border-[#EAB354]/45 hover:bg-[#16161B]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <MonitorSmartphone className="h-5 w-5 text-[#EAB354]" aria-hidden="true" />
                      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#78716C]">
                        04 · Aplikasi &amp; Deploy
                      </span>
                    </div>
                    <h3 className="mt-4 text-lg font-bold tracking-[-0.015em] text-[#F2F0EB]">
                      Versi Web, PWA Terpasang &amp; Deploy
                    </h3>
                    <p className="mt-2 text-[13.5px] leading-relaxed text-[#A8A29E]">
                      Beda pengalaman antara browser web (portal &amp; dasbor info) dan aplikasi
                      terpasang (layar pembuka ringkas langsung ke terminal), penyimpanan lokal
                      privat, serta panduan deploy Vercel dan Docker.
                    </p>
                  </div>
                  <div className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#F5C970]">
                    <span>Buka panduan &amp; PWA</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </div>
                </button>
              </div>

              {/* Read-only Market Coverage Summary */}
              <div className="mt-10 rounded-xl border border-white/[0.08] bg-[#0F0F12] p-5 sm:p-6">
                <div className="border-b border-white/[0.06] pb-4">
                  <h3 className="text-sm font-bold text-[#F2F0EB]">Cakupan Kelompok Data Pasar</h3>
                  <p className="mt-0.5 text-xs text-[#A8A29E]">
                    Ringkasan kategori instrumen publik yang terhubung tanpa kunci API.
                  </p>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
                  {[
                    { label: 'Binance Spot/Perp', sub: 'Feed utama' },
                    { label: 'OKX & Bybit', sub: 'Bursa global' },
                    { label: 'Forex & Emas', sub: 'biquote FX/CFD' },
                    { label: 'Saham & IDX', sub: 'Yahoo Finance' },
                    { label: 'DEX Pools', sub: 'GeckoTerminal' },
                    { label: 'Kurs & Makro', sub: 'Frankfurter / WB' },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex flex-col items-start rounded-lg border border-white/[0.07] bg-[#141418] px-3 py-2.5 text-left"
                    >
                      <span className="truncate w-full text-xs font-semibold text-[#F2F0EB]">
                        {item.label}
                      </span>
                      <span className="mt-0.5 font-mono text-[10px] text-[#A8A29E]">{item.sub}</span>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          </div>
        )}

        {view === 'engine' && (
          <article className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A8A29E] transition hover:text-[#F5C970]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kembali ke Dasbor</span>
            </button>

            <div className="mt-6 border-b border-white/[0.08] pb-6">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#EAB354]">
                01 · Arsitektur Chart
              </div>
              <h1
                className="mt-2 text-3xl font-light tracking-[-0.02em] text-[#F2F0EB] sm:text-4xl"
                style={{ fontFamily: "'Fraunces', var(--font-sans)" }}
              >
                Engine Chart Tunggal: Vela™
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#C9C4BA] sm:text-[15px]">
                Deddy Super Terminal menyatukan seluruh alur analisis pada satu mesin chart{' '}
                <strong className="font-semibold text-[#F2F0EB]">@luxalgo/vela</strong> (lisensi
                Apache-2.0) sehingga interaksi, indikator, gambar, dan overlay order berjalan pada
                satu kanvas terpadu tanpa perpindahan engine.
              </p>
            </div>

            <div className="mt-8 divide-y divide-white/[0.07]">
              {[
                {
                  num: '01',
                  title: 'Auto-fit presisi di semua perangkat & timeframe',
                  body: 'Setiap kali aset diganti, timeframe berpindah, atau ukuran layar berubah, chart otomatis menyesuaikan skala harga serta margin kiri, kanan, atas, dan bawah agar candle selalu berdiri tegak dan rapi.',
                },
                {
                  num: '02',
                  title: 'Alat menggambar TradingView-class',
                  body: 'Trendline, ray, channel, kotak zona, elips, poligon, keluarga Fibonacci, Gann, pitchfork, pola harmonik, Elliott, anotasi, pengukur rentang, serta proyeksi posisi long/short.',
                },
                {
                  num: '03',
                  title: 'Overlay order paper trading yang jelas',
                  body: 'Garis Entry, Take Profit, Stop Loss, dan Likuidasi tampil langsung di atas chart melalui lapisan deddy.orders. Garis likuidasi selalu putus-putus, dan seluruh label harga digeser tepat satu jarak candle ke kanan dari candle terakhir.',
                },
                {
                  num: '04',
                  title: 'Gerbang simbol bebas salah aset',
                  body: 'Setiap klik aset dari pencarian global, daftar pantau, riwayat order, maupun pemilih simbol Vela melalui kunci identifikasi provider+simbol native yang seragam dan disinkronkan sebelum workspace diinisialisasi.',
                },
                {
                  num: '05',
                  title: 'Skala performa adaptif otomatis',
                  body: 'Modul deteksi perangkat menyesuaikan kerapatan titik visual, batas DPR, dan animasi transisi berdasarkan kemampuan perangkat agar tetap ringan di ponsel maupun tajam di desktop.',
                },
              ].map((item) => (
                <div key={item.num} className="grid grid-cols-1 gap-2 py-6 sm:grid-cols-12 sm:gap-6">
                  <div className="font-mono text-sm text-[#EAB354] sm:col-span-2">{item.num}</div>
                  <div className="sm:col-span-10">
                    <h2 className="text-base font-bold text-[#F2F0EB]">{item.title}</h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#A8A29E]">{item.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </article>
        )}

        {view === 'providers' && (
          <section className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A8A29E] transition hover:text-[#F5C970]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kembali ke Dasbor</span>
            </button>

            <div className="mt-6 border-b border-white/[0.08] pb-6">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#EAB354]">
                02 · Sumber Data Tanpa Kunci API
              </div>
              <h1
                className="mt-2 text-3xl font-light tracking-[-0.02em] text-[#F2F0EB] sm:text-4xl"
                style={{ fontFamily: "'Fraunces', var(--font-sans)" }}
              >
                Direktori {TOTAL_API_COUNT} Penyedia Data Publik
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#C9C4BA] sm:text-[15px]">
                Seluruh sumber data di bawah aktif tanpa memerlukan API key pribadi. Halaman ini
                berisi daftar spesifikasi, tipe volume, batas akses, dan catatan masing-masing
                penyedia.
              </p>

              {/* Group Filters */}
              <div className="mt-6 flex flex-wrap gap-1.5">
                {PROVIDER_FILTERS.map((f) => {
                  const active = providerFilter === f.id;
                  const count = f.id === 'all' ? TOTAL_API_COUNT : (groupCounts[f.id] ?? 0);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setProviderFilter(f.id)}
                      className={`min-h-[34px] rounded-lg border px-3 text-xs font-medium transition ${
                        active
                          ? 'border-[#EAB354]/45 bg-[#D99B38]/15 text-[#F5C970]'
                          : 'border-white/[0.08] bg-[#121215] text-[#A8A29E] hover:border-white/[0.18] hover:text-[#F2F0EB]'
                      }`}
                    >
                      {f.id === 'all' ? f.label : `${f.label} (${count})`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-6 divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-[#121215]">
              {filteredProviders.map((p) => {
                const tfTotal = p.nativeCount + (p.subMin ? 4 : 0);
                return (
                  <div
                    key={p.id}
                    className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: p.badge }}
                          aria-hidden="true"
                        />
                        <h2 className="text-sm font-bold text-[#F2F0EB]">{p.label}</h2>
                        <span className="text-xs text-[#78716C]">·</span>
                        <span className="text-xs text-[#A8A29E]">{GROUP_LABELS[p.group]}</span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[#A8A29E]">
                        <span className="text-[#F5C970]">{p.accessLabel}</span>
                        <span className="text-[#57534E]">·</span>
                        <span>{VOLUME_SHORT[p.volumeType]}</span>
                        <span className="text-[#57534E]">·</span>
                        <span>{tfTotal} TF</span>
                        <span className="text-[#57534E]">·</span>
                        <span>{p.rateLimit}</span>
                      </div>

                      <p className="mt-1.5 max-w-3xl text-xs leading-relaxed text-[#8C877E]">
                        {p.caveat}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {view === 'features' && (
          <article className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A8A29E] transition hover:text-[#F5C970]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kembali ke Dasbor</span>
            </button>

            <div className="mt-6 border-b border-white/[0.08] pb-6">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#EAB354]">
                03 · Analitik &amp; Simulasi
              </div>
              <h1
                className="mt-2 text-3xl font-light tracking-[-0.02em] text-[#F2F0EB] sm:text-4xl"
                style={{ fontFamily: "'Fraunces', var(--font-sans)" }}
              >
                Indikator, Pencarian Global &amp; Paper Trading
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#C9C4BA] sm:text-[15px]">
                Seluruh alat bantu analisis dan simulasi dibangun untuk berjalan mulus di atas data
                nyata tanpa mengunci pengguna pada satu bursa saja.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
              {[
                {
                  icon: Layers,
                  title: 'Support and Resistance (10 Zona)',
                  desc: 'Membagi rentang 500 candle terakhir menjadi 10 zona horizontal Support and Resistance dengan jarak yang seragam agar struktur level harga terbaca cepat.',
                },
                {
                  icon: Gauge,
                  title: 'TRM Array (500 Candle HD)',
                  desc: 'Overlay visual multi-lapisan dengan warna terang mengkilap sepanjang 500 candle histori — bersih tanpa label sinyal BUY/SELL sehingga analisis tetap objektif.',
                },
                {
                  icon: PenTool,
                  title: '68 Indikator Kustom + 70+ Vela',
                  desc: 'Dual Squeeze Momentum, VWAP + Bands, Volume Profile, BB4 SMMA, Stochastic, Horizontal Lines, serta indikator quant dan volatilitas terintegrasi ke menu Vela.',
                },
                {
                  icon: Search,
                  title: 'Pencarian Global & Logo Aset',
                  desc: 'Katalog 100% lengkap dari 22 API tanpa pemotongan buatan, deduplikasi lintas sumber, pilihan venue alternatif, serta tampilan logo resmi jika tersedia dari API.',
                },
                {
                  icon: CandlestickChart,
                  title: 'Paper Trading Multi-Penyedia',
                  desc: 'Simulasikan order long/short lengkap dengan margin, leverage, TP/SL otomatis, perhitungan likuidasi putus-putus, dan riwayat tersimpan di perangkat.',
                },
                {
                  icon: HardDrive,
                  title: 'Sinkronisasi & Pengujian Mandiri',
                  desc: 'Panel tes sinkronisasi bawaan di modal Info Engine dan halaman Aset untuk memverifikasi katalog, harga real-time, serta ketersediaan candle tiap timeframe.',
                },
              ].map((item) => (
                <div
                  key={item.title}
                  className="rounded-xl border border-white/[0.08] bg-[#121215] p-5"
                >
                  <item.icon className="h-5 w-5 text-[#EAB354]" aria-hidden="true" />
                  <h2 className="mt-3.5 text-base font-bold text-[#F2F0EB]">{item.title}</h2>
                  <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#A8A29E]">{item.desc}</p>
                </div>
              ))}
            </div>
          </article>
        )}

        {view === 'deploy' && (
          <article className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
            <button
              type="button"
              onClick={() => navigate('home')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A8A29E] transition hover:text-[#F5C970]"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kembali ke Dasbor</span>
            </button>

            <div className="mt-6 border-b border-white/[0.08] pb-6">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#EAB354]">
                04 · Web vs Web App · Privasi · Deploy
              </div>
              <h1
                className="mt-2 text-3xl font-light tracking-[-0.02em] text-[#F2F0EB] sm:text-4xl"
                style={{ fontFamily: "'Fraunces', var(--font-sans)" }}
              >
                Dua Pengalaman: Web Portal &amp; Aplikasi Terpasang
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-relaxed text-[#C9C4BA] sm:text-[15px]">
                Aplikasi otomatis mengenali apakah dibuka dari browser web biasa atau sebagai Web
                App (PWA) yang sudah dipasang ke layar utama perangkat Anda.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-white/[0.08] bg-[#121215] p-6">
                <div className="flex items-center gap-2 text-[#EAB354]">
                  <MonitorSmartphone className="h-5 w-5" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#F2F0EB]">Versi Browser Web</h2>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[#A8A29E]">
                  Menampilkan portal informasi projek ini lengkap dengan dasbor bacaan, direktori{' '}
                  {TOTAL_API_COUNT} API publik, serta satu gerbang utama di bagian atas untuk masuk
                  ke terminal.
                </p>
              </div>

              <div className="rounded-xl border border-[#EAB354]/30 bg-[#121215] p-6">
                <div className="flex items-center gap-2 text-[#F5C970]">
                  <Smartphone className="h-5 w-5" aria-hidden="true" />
                  <h2 className="text-base font-bold text-[#F2F0EB]">Versi Web App Terpasang (PWA)</h2>
                </div>
                <p className="mt-3 text-sm leading-relaxed text-[#A8A29E]">
                  Tanpa dasbor dan tanpa halaman informasi. Saat dibuka dari ikon layar utama, hanya
                  tampil layar pembuka ringkas dengan satu tombol gerbang{' '}
                  <strong className="font-semibold text-[#F2F0EB]">Masuk ke Terminal</strong> agar
                  akses harian lebih cepat dan bersih.
                </p>
                {!pwa.isInstalled && (
                  <button
                    type="button"
                    onClick={() => setInstallModalOpen(true)}
                    className="mt-4 inline-flex min-h-[38px] items-center gap-2 rounded-lg border border-[#EAB354]/45 bg-[#D99B38]/15 px-3.5 text-xs font-semibold text-[#F5C970] hover:bg-[#D99B38]/25"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Pasang Sekarang</span>
                  </button>
                )}
              </div>
            </div>

            <div className="mt-6 rounded-xl border border-white/[0.08] bg-[#121215] p-6">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#22C58B]" aria-hidden="true" />
                <h2 className="text-base font-bold text-[#F2F0EB]">Privasi &amp; Penyimpanan Lokal</h2>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[#A8A29E]">
                Daftar pantau, indikator aktif, warna candle, akun simulasi, riwayat paper trading,
                dan pengaturan layout disimpan secara lokal di perangkat Anda. Tidak ada API key
                pribadi yang dibutuhkan untuk mengakses seluruh sumber data pasar publik.
              </p>
            </div>

            <div className="mt-6 rounded-xl border border-white/[0.08] bg-[#121215] p-6">
              <h2 className="text-base font-bold text-[#F2F0EB]">Kesiapan Deploy Produksi</h2>
              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3 text-xs leading-relaxed text-[#A8A29E]">
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#F5C970]">
                    Vercel (Serverless)
                  </div>
                  <p className="mt-1.5">
                    Proxy berjalan di <span className="font-mono text-[#D7D3CA]">api/**</span> region{' '}
                    <span className="font-mono text-[#D7D3CA]">sin1</span> dengan build statis{' '}
                    <span className="font-mono text-[#D7D3CA]">dist/</span> dan cache PWA otomatis.
                  </p>
                </div>
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#F5C970]">
                    Docker
                  </div>
                  <p className="mt-1.5">
                    Multi-stage build Node 24 yang menjalankan{' '}
                    <span className="font-mono text-[#D7D3CA]">server.ts</span> untuk file statis,
                    proxy API, validasi, dan bridge SSE real-time.
                  </p>
                </div>
                <div>
                  <div className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-[#F5C970]">
                    VPS / Node.js
                  </div>
                  <p className="mt-1.5">
                    Jalankan <span className="font-mono text-[#D7D3CA]">npm run build</span> lalu{' '}
                    <span className="font-mono text-[#D7D3CA]">NODE_ENV=production npm start</span>{' '}
                    pada port 3000.
                  </p>
                </div>
              </div>
            </div>
          </article>
        )}

        {/* Footer */}
        <footer className="border-t border-white/[0.08] bg-[#0B0B0D]">
          <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-7 text-xs text-[#78716C] sm:flex-row sm:items-center sm:px-6">
            <div>
              <span className="font-semibold text-[#C9C4BA]">Deddy Super Terminal v2.25.3</span>
              <span className="mx-2 text-[#44403C]">·</span>
              <span>Engine chart Vela™ (@luxalgo/vela, Apache-2.0)</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <button
                type="button"
                onClick={() => navigate('providers')}
                className="transition hover:text-[#F5C970]"
              >
                {TOTAL_API_COUNT} API Publik
              </button>
              <button
                type="button"
                onClick={() => navigate('deploy')}
                className="transition hover:text-[#F5C970]"
              >
                PWA &amp; Deploy
              </button>
            </div>
          </div>
        </footer>
      </div>

      {installModalOpen && (
        <PWAInstallModal
          isOpen={installModalOpen}
          canPrompt={pwa.canPrompt}
          isInstalled={pwa.isInstalled}
          isIOS={pwa.isIOS}
          isAndroid={pwa.isAndroid}
          canFullscreen={pwa.canFullscreen}
          isFullscreen={pwa.isFullscreen}
          onClose={() => setInstallModalOpen(false)}
          onDismiss={() => {
            pwa.dismissPrompt();
            setInstallModalOpen(false);
          }}
          onInstall={pwa.promptInstall}
          onToggleFullscreen={pwa.toggleFullscreen}
        />
      )}
    </div>
  );
};
