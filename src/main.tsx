import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { Analytics } from '@vercel/analytics/react';
import App from './App.tsx';
import { AppGate } from './components/AppGate.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { PWAInstallGate } from './components/PWAInstallGate.tsx';
import { installGlobalButtonSounds } from './services/soundEngine.ts';
import { applyPerfTier } from './services/perfTier.ts';
import './index.css';
import './liquidGlassTheme.css';
import './liquidGlassFinish.css';

// Terapkan tema terang sebelum React mount, termasuk saat dibuka dari PWA cache lama.
if (typeof document !== 'undefined') document.documentElement.classList.remove('dark');

installGlobalButtonSounds();
// deteksi kemampuan perangkat sebelum React mount (hp / tablet / desktop)
applyPerfTier();

/**
 * Sinkronisasi PWA — instalan selalu tampil versi terbaru, sama 100% dengan web.
 *
 * registerType 'autoUpdate' membuat SW baru langsung skipWaiting + clientsClaim
 * begitu terdeteksi. Yang kurang biasanya: halaman yang sedang berjalan tetap
 * memakai aset lama sampai pengguna menutup aplikasi sendiri. Di sini kita:
 *   1. Muat ulang sekali ketika SW baru mengambil alih halaman (controllerchange)
 *      — hanya bila halaman memang sudah terkontrol (bukan install pertama).
 *   2. Periksa SW baru setiap kali aplikasi kembali ke foreground dan setiap
 *      15 menit selama sesi terbuka, agar instalan yang jarang ditutup tetap
 *      mengikuti deploy terakhir.
 */
function setupServiceWorkerRuntime(): void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  let reloading = false;
  const hadController = !!navigator.serviceWorker.controller;
  const wasRecentlyReloaded = (() => {
    try {
      return Date.now() - Number(sessionStorage.getItem('pwa_forced_reload_at') || '0') < 10_000;
    } catch {
      return false;
    }
  })();

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading || wasRecentlyReloaded) return;
    reloading = true;
    try {
      sessionStorage.setItem('pwa_forced_reload_at', String(Date.now()));
    } catch {
      /* no-op */
    }
    window.location.reload();
  });

  registerSW({ immediate: true });

  const checkForUpdate = async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg?.update();
    } catch {
      /* offline / privat mode: lewati */
    }
  };

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate();
  });
  window.setTimeout(() => void checkForUpdate(), 1_200);
  window.setInterval(() => void checkForUpdate(), 5 * 60 * 1000);
}

if (import.meta.env.PROD) {
  setupServiceWorkerRuntime();
} else if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((registrations) => {
      for (const reg of registrations) {
        void reg.unregister().catch(() => {});
      }
    })
    .catch(() => {});
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <ErrorBoundary scopeLabel="app">
      <AppGate>
        <App />
        {/* Pop-up + tombol install PWA; mount setelah splash selesai */}
        <PWAInstallGate />
      </AppGate>
      <Analytics />
    </ErrorBoundary>
  );
}
