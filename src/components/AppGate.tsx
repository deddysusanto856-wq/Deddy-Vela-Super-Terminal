import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3 } from 'lucide-react';
import { warmupSymbolsBackground } from '../services/binanceApi';
import { SplashGlobe3D } from './SplashGlobe3D';
import { WebPortal } from './WebPortal';
import { StandaloneGate } from './StandaloneGate';
import { setTerminalEntryIntent } from '../app/entryIntent';
import { PWAInstallGate } from './PWAInstallGate';

const BOOT_MIN_MS = 1_400;
const BOOT_MAX_MS = 3_600;

/**
 * Alur masuk aplikasi:
 *   - Browser Web        : portal (info projek + dasbor + gerbang bacaan) → boot → app
 *   - Web App / PWA      : standalone (tampilan awal ringkas + tombol gerbang) → boot → app
 *
 * Override pengujian lewat URL query:
 *   - ?app=1 → paksa tampilan Web App terpasang (standalone)
 *   - ?web=1 → paksa tampilan Browser Web (portal)
 */
type GatePhase = 'portal' | 'standalone' | 'boot' | 'app';

function isFullscreenApiActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement);
}

/** Apakah aplikasi berjalan sebagai Web App terpasang (PWA / Add to Home Screen)? */
export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('web') === '1') return false;
    if (params.get('app') === '1') return true;

    const nav = navigator as Navigator & { standalone?: boolean };
    if (nav.standalone === true) return true;

    if (typeof window.matchMedia === 'function') {
      if (window.matchMedia('(display-mode: standalone)').matches) return true;
      if (window.matchMedia('(display-mode: minimal-ui)').matches) return true;
      if (
        window.matchMedia('(display-mode: fullscreen)').matches &&
        !isFullscreenApiActive()
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

const BootScreen: React.FC<{ onDone: () => void }> = ({ onDone }) => {
  const [progress, setProgress] = useState(12);

  useEffect(() => {
    const started = Date.now();
    let done = false;
    warmupSymbolsBackground();
    const finish = () => {
      if (done) return;
      done = true;
      const elapsed = Date.now() - started;
      const wait = Math.max(0, BOOT_MIN_MS - elapsed);
      setTimeout(onDone, wait + 180);
    };
    const deadline = setTimeout(finish, BOOT_MAX_MS);
    const tick = setInterval(() => {
      const elapsed = Date.now() - started;
      setProgress(Math.min(97, 12 + (elapsed / (BOOT_MIN_MS + 400)) * 86));
    }, 90);
    const quick = setTimeout(finish, Math.max(BOOT_MIN_MS, 700));
    return () => {
      clearTimeout(deadline);
      clearInterval(tick);
      clearTimeout(quick);
    };
  }, [onDone]);

  return (
    <div
      className="absolute inset-0 z-20 flex items-center justify-center"
      data-boot-screen
      style={{
        background:
          'radial-gradient(ellipse 60% 44% at 50% 8%, rgba(217,155,56,0.085), transparent 62%), radial-gradient(ellipse 50% 40% at 88% 92%, rgba(217,155,56,0.04), transparent 58%), #0B0B0D',
      }}
    >
      <div className="w-full max-w-sm space-y-4 px-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#D99B38]/34 bg-[#D99B38]/12">
          <BarChart3 className="h-6 w-6 text-[#EAB354]" />
        </div>
        <div className="h-1.5 overflow-hidden rounded-full border border-white/[0.06] bg-white/[0.08]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#C8882A] via-[#EAB354] to-[#F5C970] transition-[width] duration-150"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="font-mono text-[10px] uppercase tracking-[0.28em] text-[#78716C]">
          Menyiapkan workspace terminal
        </div>
      </div>
    </div>
  );
};

export const AppGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [phase, setPhase] = useState<GatePhase>(() =>
    isStandaloneApp() ? 'standalone' : 'portal',
  );

  const enterTerminal = useCallback(() => {
    setTerminalEntryIntent({ screen: 'chart' });
    setPhase('boot');
  }, []);

  const handleBootDone = useCallback(() => setPhase('app'), []);

  useEffect(() => {
    warmupSymbolsBackground();
  }, []);

  let content: React.ReactNode;
  if (phase === 'app') {
    content = children;
  } else if (phase === 'standalone') {
    content = <StandaloneGate onEnterTerminal={enterTerminal} />;
  } else if (phase === 'portal') {
    content = <WebPortal onEnterTerminal={enterTerminal} />;
  } else {
    content = (
      <div className="fixed inset-0 overflow-hidden bg-[#09090B]" data-app-gate="boot">
        <SplashGlobe3D compact />
        <BootScreen onDone={handleBootDone} />
      </div>
    );
  }

  return (
    <>
      {content}
      {phase === 'portal' || phase === 'app' ? <PWAInstallGate /> : null}
    </>
  );
};
