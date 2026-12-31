/**
 * Deddy ST — VelaChartPanel.
 *
 * Integrasi penuh Vela™ (@luxalgo/vela) ke Deddy Super Terminal:
 * - Workspace lengkap (topbar simbol/timeframe/style, menu 70+ indikator bawaan,
 *   status line, watermark, bottom bar rentang+jam+timezone, object tree,
 *   keyboard-first UX).
 * - Semua provider bawaan Vela (Binance spot/perp, Coinbase, Hyperliquid) +
 *   jembatan finansial Deddy (seluruh 21 API publik non-Binance aktif).
 * - Fitur lengkap engine klasik terintegrasi: warna candle, crosshair ON/OFF,
 *   auto-fit/reset view, overlay order multi-provider, 68 indikator klasik + 70+ bawaan Vela.
 */

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { BinanceProvider } from '@luxalgo/vela/providers/binance';
import { CoinbaseProvider } from '@luxalgo/vela/providers/coinbase';
import { HyperliquidProvider } from '@luxalgo/vela/providers/hyperliquid';
import { registerWidgetAction, type IndicatorHandle, type LegendIndicatorInfo, type Vela } from '@luxalgo/vela';
import { AlertTriangle } from 'lucide-react';
import { DeddyFinancialProvider } from '../vela/finProvider';
import { type FinInstrument } from '../services/financialSources';
import { type CandleColorConfig, type MarketType, type Timeframe } from '../types/market';
import type { IndicatorId, IndicatorInstance } from '../indicators/types';
import {
  fromVelaMarket,
  terminalTfToVela,
  velaTfToTerminal,
  toVelaMarket,
  type TerminalMarketRef,
} from '../vela/marketMap';
import { DEDDY_VELA_STORAGE_KEY, deddyVelaTheme } from '../vela/theme';
import {
  registerDeddyOrdersOverlay,
  refreshDeddyOrdersOverlay,
  setDeddyOrderLines,
  type DeddyOrderLine,
} from '../vela/deddyOverlays';
import { registerUnifiedDragDrawingTools } from '../vela/drawingTools';
import { loadOrAdoptDrawingDocument, saveDrawingDocument } from '../vela/drawingPersistence';
import {
  classicIdFromType,
  classicTypeForId,
  registerAllClassicIndicators,
  registerClassicIndicatorSettings,
} from '../vela/classicIndicators';

interface SyncedClassicEntry {
  handle: IndicatorHandle;
  id: IndicatorId;
  paramsKey: string;
  visible: boolean;
}

export interface VelaClassicSettingsRequest {
  instanceId: string | null;
  id: IndicatorId;
  params: Record<string, number | boolean | string>;
  visible: boolean;
}

function extractPrimitiveInputs(
  raw: Record<string, unknown> | undefined,
): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  if (!raw) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      typeof value === 'string'
    ) {
      out[key] = value;
    }
  }
  return out;
}

export interface VelaChartPanelHandle {
  resetToDefaultView: () => void;
  addNativeIndicator: (type: string) => void;
  removeNativeIndicator: (type: string) => void;
  setNativeIndicatorVisibility: (type: string, visible: boolean) => void;
}

export interface UnifiedNativeIndicatorInfo {
  type: string;
  title: string;
  supported: boolean;
  present: boolean;
  multiInstance?: boolean;
  instanceCount: number;
  visible: boolean;
}

export interface VelaChartPanelProps {
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
  finInstrument: FinInstrument | null;
  /** Garis harga order paper-trading aktif (overlay deddy.orders). */
  orderLines: DeddyOrderLine[];
  /** Daftar indikator aktif dari header terminal agar sinkron ke Vela™. */
  activeIndicators?: IndicatorInstance[];
  /** Konfigurasi warna candle (body, border, wick) dari modal Warna Candle. */
  candleColors?: CandleColorConfig;
  /** Status crosshair global ON/OFF dari header terminal. */
  crosshairEnabled?: boolean;
  /** Dipanggil saat user mengubah simbol/timeframe dari dalam chart Vela. */
  onMarketChange?: (ref: TerminalMarketRef) => void;
  /** Dipanggil saat user menekan simbol / mengetik simbol di Vela agar memakai pencarian global API publik. */
  onRequestGlobalSearch?: (initialQuery?: string) => void;
  /** Dipanggil saat user menekan gear / double-click legend / settings indikator di Vela™. */
  onOpenIndicatorSettings?: (req: VelaClassicSettingsRequest) => string | null;
  /** Dipanggil saat visibilitas indikator diubah dari legend / object tree Vela™. */
  onSyncIndicatorVisibility?: (instanceId: string, visible: boolean) => void;
  /** Dipanggil saat input indikator diubah dari dalam Vela™. */
  onSyncIndicatorParams?: (
    instanceId: string,
    params: Record<string, number | boolean | string>,
  ) => void;
  /** Dipanggil saat indikator dihapus dari legend Vela™. */
  onRemoveIndicator?: (instanceId: string) => void;
  /** Pustaka native Vela diperbarui untuk modal indikator gabungan. */
  onNativeIndicatorCatalogChange?: (items: UnifiedNativeIndicatorInfo[]) => void;
  /** Satu tombol Indicators bawaan Vela membuka katalog indikator terminal. */
  onOpenIndicatorLibrary?: () => void;
}

function applyCandleColorsToVela(chart: Vela | null, colors?: CandleColorConfig) {
  if (!chart || !colors) return;
  try {
    chart.renderer.set({
      upColor: colors.upColor,
      downColor: colors.downColor,
    });
  } catch {
    /* noop */
  }
  try {
    chart.renderer.applyConfig({
      candles: {
        upColor: colors.upColor,
        downColor: colors.downColor,
        bodyVisible: true,
        borderVisible: true,
        borderUpColor: colors.borderUpColor,
        borderDownColor: colors.borderDownColor,
        wickVisible: true,
        wickUpColor: colors.wickUpColor,
        wickDownColor: colors.wickDownColor,
      },
    });
  } catch {
    /* noop */
  }
}

function applyCrosshairToVela(chart: Vela | null, enabled: boolean) {
  if (!chart) return;
  try {
    chart.renderer.set(
      'crosshairOverride',
      enabled ? null : { vertical: false, horizontal: false },
    );
  } catch {
    /* noop */
  }
}

function applyAutoFitToVela(chart: Vela | null) {
  if (!chart) return;
  try {
    chart.renderer.applyConfig({
      margins: {
        top: 10,
        bottom: 10,
        right: 8,
      },
    });
  } catch {
    /* noop */
  }
  try {
    chart.renderer.set('autoScale', true);
  } catch {
    /* noop */
  }
  // Skala harga hanya mengikuti candle chart; garis/label overlay order (entry, TP, SL,
  // LIQ, history) tidak melebarkan jangkauan harga.
  try {
    chart.renderer.set('scalePriceOnly', true);
  } catch {
    /* noop */
  }
  try {
    chart.resize();
  } catch {
    /* noop */
  }
  try {
    const rendererWithReset = chart.renderer as unknown as { resetView?: () => void };
    if (typeof rendererWithReset.resetView === 'function') {
      rendererWithReset.resetView();
    } else {
      chart.setVisibleRangePreset('ALL');
    }
  } catch {
    try {
      chart.setVisibleRangePreset('ALL');
    } catch {
      /* noop */
    }
  }
}

function inferVelaProviderName(velaSymbol: string): string {
  const upper = velaSymbol.trim().toUpperCase();
  if (upper.startsWith('DEDDY:')) return 'deddy';
  if (upper.startsWith('COINBASE:')) return 'coinbase';
  if (upper.startsWith('HYPERLIQUID:')) return 'hyperliquid';
  return 'binance';
}

function makeVelaMarketKey(velaSymbol: string, velaTf: string): string {
  return `${velaSymbol.trim()}|${velaTf.trim()}`;
}

/**
 * Selaraskan simbol/provider/timeframe tersimpan Vela dengan prop terminal
 * sebelum VelaWorkspace dipasang, agar persistence lokal tidak pernah
 * menimpa Aset A yang baru dipilih dengan Aset B yang sebelumnya dibuka.
 * Gambar, favorit, preset indikator, tema, dan zona waktu tetap dipertahankan.
 */
function syncPersistedVelaMarket(
  storageKey: string,
  velaSymbol: string,
  velaTf: string,
  provider: string,
): void {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.charts)) return;
    let changed = false;
    const nextCharts = parsed.charts.map((entry) => {
      if (!entry || typeof entry !== 'object') return entry;
      const c = entry as Record<string, unknown>;
      if (c.symbol !== velaSymbol || c.timeframe !== velaTf || c.provider !== provider) {
        changed = true;
        return { ...c, symbol: velaSymbol, timeframe: velaTf, provider };
      }
      return entry;
    });
    if (changed) {
      window.localStorage.setItem(storageKey, JSON.stringify({ ...parsed, charts: nextCharts }));
    }
  } catch {
    /* abaikan jika JSON persistence rusak; Vela akan memulainya dari props */
  }
}

// Use the Vela toolbar as the single entry to the combined indicator catalog.
let openUnifiedIndicatorLibrary: (() => void) | null = null;
registerWidgetAction({
  id: 'indicators',
  target: 'topbar',
  label: 'Indicators',
  run: () => openUnifiedIndicatorLibrary?.(),
});

function scheduleAutoFitToVela(chart: Vela | null, timersRef: { current: number[] }) {
  if (!chart) return;
  for (const id of timersRef.current) window.clearTimeout(id);
  timersRef.current = [];
  applyAutoFitToVela(chart);
  const t1 = window.setTimeout(() => applyAutoFitToVela(chart), 120);
  const t2 = window.setTimeout(() => applyAutoFitToVela(chart), 420);
  timersRef.current.push(t1, t2);
}

const VelaChartPanel = forwardRef<VelaChartPanelHandle, VelaChartPanelProps>(function VelaChartPanel(
  {
    symbol,
    market,
    timeframe,
    finInstrument,
    orderLines,
    activeIndicators = [],
    candleColors,
    crosshairEnabled = true,
    onMarketChange,
    onRequestGlobalSearch,
    onOpenIndicatorSettings,
    onSyncIndicatorVisibility,
    onSyncIndicatorParams,
    onRemoveIndicator,
    onNativeIndicatorCatalogChange,
    onOpenIndicatorLibrary,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<VelaWorkspace | null>(null);
  const chartRef = useRef<Vela | null>(null);
  const appliedRef = useRef<string>('');
  const desiredMarketRef = useRef<{ symbol: string; velaTf: string; key: string }>({
    symbol: '',
    velaTf: '',
    key: '',
  });
  const switchSeqRef = useRef(0);
  const suppressMarketEventRef = useRef(false);
  const syncedClassicRef = useRef<Map<string, SyncedClassicEntry>>(new Map());
  const velaIdToInstanceRef = useRef<Map<string, string>>(new Map());
  const indicatorsRef = useRef<IndicatorInstance[]>(activeIndicators);
  indicatorsRef.current = activeIndicators;
  const candleColorsRef = useRef<CandleColorConfig | undefined>(candleColors);
  candleColorsRef.current = candleColors;
  const crosshairEnabledRef = useRef<boolean>(crosshairEnabled);
  crosshairEnabledRef.current = crosshairEnabled;
  const changeCbRef = useRef(onMarketChange);
  changeCbRef.current = onMarketChange;
  const searchCbRef = useRef(onRequestGlobalSearch);
  searchCbRef.current = onRequestGlobalSearch;
  const openSettingsCbRef = useRef(onOpenIndicatorSettings);
  openSettingsCbRef.current = onOpenIndicatorSettings;
  const syncVisCbRef = useRef(onSyncIndicatorVisibility);
  syncVisCbRef.current = onSyncIndicatorVisibility;
  const syncParamsCbRef = useRef(onSyncIndicatorParams);
  syncParamsCbRef.current = onSyncIndicatorParams;
  const removeCbRef = useRef(onRemoveIndicator);
  removeCbRef.current = onRemoveIndicator;
  const nativeCatalogCbRef = useRef(onNativeIndicatorCatalogChange);
  nativeCatalogCbRef.current = onNativeIndicatorCatalogChange;
  const openIndicatorLibraryCbRef = useRef(onOpenIndicatorLibrary);
  openIndicatorLibraryCbRef.current = onOpenIndicatorLibrary;

  const refreshNativeIndicatorCatalog = (chart: Vela | null) => {
    if (!chart) {
      nativeCatalogCbRef.current?.([]);
      return;
    }
    const activeHandles = chart.indicators();
    void chart.availableNativeIndicators().then((entries) => {
      const nativeEntries = entries
        .filter((entry) => !entry.type.startsWith('deddy.'))
        .map((entry) => {
          const matching = activeHandles.filter((handle) => handle.nativeType === entry.type);
          return {
            type: entry.type,
            title: entry.title,
            supported: entry.supported,
            present: matching.length > 0,
            multiInstance: entry.multiInstance,
            instanceCount: matching.length,
            visible: matching.length > 0 && matching.every((handle) => handle.visible),
          };
        });
      nativeCatalogCbRef.current?.(nativeEntries);
    }).catch(() => {
      nativeCatalogCbRef.current?.([]);
    });
  };
  const [notice, setNotice] = useState<string | null>(null);
  const fitTimersRef = useRef<number[]>([]);

  useImperativeHandle(
    ref,
    () => ({
      resetToDefaultView: () => {
        scheduleAutoFitToVela(chartRef.current, fitTimersRef);
      },
      addNativeIndicator: (type: string) => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.addNativeIndicator(type);
        refreshNativeIndicatorCatalog(chart);
      },
      removeNativeIndicator: (type: string) => {
        const chart = chartRef.current;
        if (!chart) return;
        const handle = chart.indicators().filter((item) => item.nativeType === type).at(-1);
        handle?.remove();
        refreshNativeIndicatorCatalog(chart);
      },
      setNativeIndicatorVisibility: (type: string, visible: boolean) => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.indicators()
          .filter((item) => item.nativeType === type)
          .forEach((item) => item.setVisible(visible));
        refreshNativeIndicatorCatalog(chart);
      },
    }),
    [],
  );

  const syncClassicIndicators = (chart: Vela | null, list: IndicatorInstance[]) => {
    if (!chart) return;
    const synced = syncedClassicRef.current;
    const reverse = velaIdToInstanceRef.current;
    const nextIds = new Set<string>();

    for (const inst of list) {
      nextIds.add(inst.instanceId);
      const paramsKey = JSON.stringify(inst.params ?? {});
      const existing = synced.get(inst.instanceId);

      if (!existing || existing.id !== inst.id) {
        if (existing) {
          reverse.delete(existing.handle.id);
          try {
            existing.handle.remove();
          } catch {
            /* noop */
          }
          synced.delete(inst.instanceId);
        }
        try {
          const handle = chart.addNativeIndicator(classicTypeForId(inst.id), {
            inputs: inst.params,
          });
          synced.set(inst.instanceId, {
            handle,
            id: inst.id,
            paramsKey,
            visible: inst.visible,
          });
          reverse.set(handle.id, inst.instanceId);
          if (!inst.visible) {
            handle.setVisible(false);
          }
        } catch {
          /* skip single failed indicator so others keep rendering */
        }
        continue;
      }

      if (existing.paramsKey !== paramsKey) {
        existing.paramsKey = paramsKey;
        try {
          existing.handle.setInputs(inst.params);
        } catch {
          /* noop */
        }
      }
      if (existing.visible !== inst.visible) {
        existing.visible = inst.visible;
        try {
          existing.handle.setVisible(inst.visible);
        } catch {
          /* noop */
        }
      }
    }

    for (const [instanceId, entry] of synced.entries()) {
      if (nextIds.has(instanceId)) continue;
      reverse.delete(entry.handle.id);
      synced.delete(instanceId);
      try {
        entry.handle.remove();
      } catch {
        /* noop */
      }
    }
  };

  const finSourceId = finInstrument?.sourceId ?? null;
  const finNative = finInstrument?.native ?? null;

  // ---- Mount: bangun workspace Vela satu kali -------------------------------
  useEffect(() => {
/**
 * Deddy ST — VelaChartPanel.
 *
 * Integrasi penuh Vela™ (@luxalgo/vela) ke Deddy Super Terminal:
 * - Workspace lengkap (topbar simbol/timeframe/style, menu 70+ indikator bawaan,
 *   status line, watermark, bottom bar rentang+jam+timezone, object tree,
 *   keyboard-first UX).
 * - Semua provider bawaan Vela (Binance spot/perp, Coinbase, Hyperliquid) +
 *   jembatan finansial Deddy (seluruh 21 API publik non-Binance aktif).
 * - Fitur lengkap engine klasik terintegrasi: warna candle, crosshair ON/OFF,
 *   auto-fit/reset view, overlay order multi-provider, 68 indikator klasik + 70+ bawaan Vela.
 */

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { BinanceProvider } from '@luxalgo/vela/providers/binance';
import { CoinbaseProvider } from '@luxalgo/vela/providers/coinbase';
import { HyperliquidProvider } from '@luxalgo/vela/providers/hyperliquid';
import { registerWidgetAction, type IndicatorHandle, type LegendIndicatorInfo, type Vela } from '@luxalgo/vela';
import { AlertTriangle } from 'lucide-react';
import { DeddyFinancialProvider } from '../vela/finProvider';
import { type FinInstrument } from '../services/financialSources';
import { type CandleColorConfig, type MarketType, type Timeframe } from '../types/market';
import type { IndicatorId, IndicatorInstance } from '../indicators/types';
import {
  fromVelaMarket,
  terminalTfToVela,
  velaTfToTerminal,
  toVelaMarket,
  type TerminalMarketRef,
} from '../vela/marketMap';
import { DEDDY_VELA_STORAGE_KEY, deddyVelaTheme } from '../vela/theme';
import {
  registerDeddyOrdersOverlay,
  refreshDeddyOrdersOverlay,
  setDeddyOrderLines,
  type DeddyOrderLine,
} from '../vela/deddyOverlays';
import { registerUnifiedDragDrawingTools } from '../vela/drawingTools';
import { loadOrAdoptDrawingDocument, saveDrawingDocument } from '../vela/drawingPersistence';
import {
  classicIdFromType,
  classicTypeForId,
  registerAllClassicIndicators,
  registerClassicIndicatorSettings,
} from '../vela/classicIndicators';

interface SyncedClassicEntry {
  handle: IndicatorHandle;
  id: IndicatorId;
  paramsKey: string;
  visible: boolean;
}

export interface VelaClassicSettingsRequest {
  instanceId: string | null;
  id: IndicatorId;
  params: Record<string, number | boolean | string>;
  visible: boolean;
}

function extractPrimitiveInputs(
  raw: Record<string, unknown> | undefined,
): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  if (!raw) return out;
  for (const [key, value] of Object.entries(raw)) {
    if (
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      typeof value === 'string'
    ) {
      out[key] = value;
    }
  }
  return out;
}

export interface VelaChartPanelHandle {
  resetToDefaultView: () => void;
  addNativeIndicator: (type: string) => void;
  removeNativeIndicator: (type: string) => void;
  setNativeIndicatorVisibility: (type: string, visible: boolean) => void;
}

export interface UnifiedNativeIndicatorInfo {
  type: string;
  title: string;
  supported: boolean;
  present: boolean;
  multiInstance?: boolean;
  instanceCount: number;
  visible: boolean;
}

export interface VelaChartPanelProps {
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
  finInstrument: FinInstrument | null;
  /** Garis harga order paper-trading aktif (overlay deddy.orders). */
  orderLines: DeddyOrderLine[];
  /** Daftar indikator aktif dari header terminal agar sinkron ke Vela™. */
  activeIndicators?: IndicatorInstance[];
  /** Konfigurasi warna candle (body, border, wick) dari modal Warna Candle. */
  candleColors?: CandleColorConfig;
  /** Status crosshair global ON/OFF dari header terminal. */
  crosshairEnabled?: boolean;
  /** Dipanggil saat user mengubah simbol/timeframe dari dalam chart Vela. */
  onMarketChange?: (ref: TerminalMarketRef) => void;
  /** Dipanggil saat user menekan simbol / mengetik simbol di Vela agar memakai pencarian global API publik. */
  onRequestGlobalSearch?: (initialQuery?: string) => void;
  /** Dipanggil saat user menekan gear / double-click legend / settings indikator di Vela™. */
  onOpenIndicatorSettings?: (req: VelaClassicSettingsRequest) => string | null;
  /** Dipanggil saat visibilitas indikator diubah dari legend / object tree Vela™. */
  onSyncIndicatorVisibility?: (instanceId: string, visible: boolean) => void;
  /** Dipanggil saat input indikator diubah dari dalam Vela™. */
  onSyncIndicatorParams?: (
    instanceId: string,
    params: Record<string, number | boolean | string>,
  ) => void;
  /** Dipanggil saat indikator dihapus dari legend Vela™. */
  onRemoveIndicator?: (instanceId: string) => void;
  /** Pustaka native Vela diperbarui untuk modal indikator gabungan. */
  onNativeIndicatorCatalogChange?: (items: UnifiedNativeIndicatorInfo[]) => void;
  /** Satu tombol Indicators bawaan Vela membuka katalog indikator terminal. */
  onOpenIndicatorLibrary?: () => void;
}

function applyCandleColorsToVela(chart: Vela | null, colors?: CandleColorConfig) {
  if (!chart || !colors) return;
  try {
    chart.renderer.set({
      upColor: colors.upColor,
      downColor: colors.downColor,
    });
  } catch {
    /* noop */
  }
  try {
    chart.renderer.applyConfig({
      candles: {
        upColor: colors.upColor,
        downColor: colors.downColor,
        bodyVisible: true,
        borderVisible: true,
        borderUpColor: colors.borderUpColor,
        borderDownColor: colors.borderDownColor,
        wickVisible: true,
        wickUpColor: colors.wickUpColor,
        wickDownColor: colors.wickDownColor,
      },
    });
  } catch {
    /* noop */
  }
}

function applyCrosshairToVela(chart: Vela | null, enabled: boolean) {
  if (!chart) return;
  try {
    chart.renderer.set(
      'crosshairOverride',
      enabled ? null : { vertical: false, horizontal: false },
    );
  } catch {
    /* noop */
  }
}

function applyAutoFitToVela(chart: Vela | null) {
  if (!chart) return;
  try {
    chart.renderer.applyConfig({
      margins: {
        top: 10,
        bottom: 10,
        right: 8,
      },
    });
  } catch {
    /* noop */
  }
  try {
    chart.renderer.set('autoScale', true);
  } catch {
    /* noop */
  }
  // Skala harga hanya mengikuti candle chart; garis/label overlay order (entry, TP, SL,
  // LIQ, history) tidak melebarkan jangkauan harga.
  try {
    chart.renderer.set('scalePriceOnly', true);
  } catch {
    /* noop */
  }
  try {
    chart.resize();
  } catch {
    /* noop */
  }
  try {
    const rendererWithReset = chart.renderer as unknown as { resetView?: () => void };
    if (typeof rendererWithReset.resetView === 'function') {
      rendererWithReset.resetView();
    } else {
      chart.setVisibleRangePreset('ALL');
    }
  } catch {
    try {
      chart.setVisibleRangePreset('ALL');
    } catch {
      /* noop */
    }
  }
}

function inferVelaProviderName(velaSymbol: string): string {
  const upper = velaSymbol.trim().toUpperCase();
  if (upper.startsWith('DEDDY:')) return 'deddy';
  if (upper.startsWith('COINBASE:')) return 'coinbase';
  if (upper.startsWith('HYPERLIQUID:')) return 'hyperliquid';
  return 'binance';
}

function makeVelaMarketKey(velaSymbol: string, velaTf: string): string {
  return `${velaSymbol.trim()}|${velaTf.trim()}`;
}

/**
 * Selaraskan simbol/provider/timeframe tersimpan Vela dengan prop terminal
 * sebelum VelaWorkspace dipasang, agar persistence lokal tidak pernah
 * menimpa Aset A yang baru dipilih dengan Aset B yang sebelumnya dibuka.
 * Gambar, favorit, preset indikator, tema, dan zona waktu tetap dipertahankan.
 */
function syncPersistedVelaMarket(
  storageKey: string,
  velaSymbol: string,
  velaTf: string,
  provider: string,
): void {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.charts)) return;
    let changed = false;
    const nextCharts = parsed.charts.map((entry) => {
      if (!entry || typeof entry !== 'object') return entry;
      const c = entry as Record<string, unknown>;
      if (c.symbol !== velaSymbol || c.timeframe !== velaTf || c.provider !== provider) {
        changed = true;
        return { ...c, symbol: velaSymbol, timeframe: velaTf, provider };
      }
      return entry;
    });
    if (changed) {
      window.localStorage.setItem(storageKey, JSON.stringify({ ...parsed, charts: nextCharts }));
    }
  } catch {
    /* abaikan jika JSON persistence rusak; Vela akan memulainya dari props */
  }
}

// Use the Vela toolbar as the single entry to the combined indicator catalog.
let openUnifiedIndicatorLibrary: (() => void) | null = null;
registerWidgetAction({
  id: 'indicators',
  target: 'topbar',
  label: 'Indicators',
  run: () => openUnifiedIndicatorLibrary?.(),
});

function scheduleAutoFitToVela(chart: Vela | null, timersRef: { current: number[] }) {
  if (!chart) return;
  for (const id of timersRef.current) window.clearTimeout(id);
  timersRef.current = [];
  applyAutoFitToVela(chart);
  const t1 = window.setTimeout(() => applyAutoFitToVela(chart), 120);
  const t2 = window.setTimeout(() => applyAutoFitToVela(chart), 420);
  timersRef.current.push(t1, t2);
}

const VelaChartPanel = forwardRef<VelaChartPanelHandle, VelaChartPanelProps>(function VelaChartPanel(
  {
    symbol,
    market,
    timeframe,
    finInstrument,
    orderLines,
    activeIndicators = [],
    candleColors,
    crosshairEnabled = true,
    onMarketChange,
    onRequestGlobalSearch,
    onOpenIndicatorSettings,
    onSyncIndicatorVisibility,
    onSyncIndicatorParams,
    onRemoveIndicator,
    onNativeIndicatorCatalogChange,
    onOpenIndicatorLibrary,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<VelaWorkspace | null>(null);
  const chartRef = useRef<Vela | null>(null);
  const appliedRef = useRef<string>('');
  const desiredMarketRef = useRef<{ symbol: string; velaTf: string; key: string }>({
    symbol: '',
    velaTf: '',
    key: '',
  });
  const switchSeqRef = useRef(0);
  const suppressMarketEventRef = useRef(false);
  const syncedClassicRef = useRef<Map<string, SyncedClassicEntry>>(new Map());
  const velaIdToInstanceRef = useRef<Map<string, string>>(new Map());
  const indicatorsRef = useRef<IndicatorInstance[]>(activeIndicators);
  indicatorsRef.current = activeIndicators;
  const candleColorsRef = useRef<CandleColorConfig | undefined>(candleColors);
  candleColorsRef.current = candleColors;
  const crosshairEnabledRef = useRef<boolean>(crosshairEnabled);
  crosshairEnabledRef.current = crosshairEnabled;
  const changeCbRef = useRef(onMarketChange);
  changeCbRef.current = onMarketChange;
  const searchCbRef = useRef(onRequestGlobalSearch);
  searchCbRef.current = onRequestGlobalSearch;
  const openSettingsCbRef = useRef(onOpenIndicatorSettings);
  openSettingsCbRef.current = onOpenIndicatorSettings;
  const syncVisCbRef = useRef(onSyncIndicatorVisibility);
  syncVisCbRef.current = onSyncIndicatorVisibility;
  const syncParamsCbRef = useRef(onSyncIndicatorParams);
  syncParamsCbRef.current = onSyncIndicatorParams;
  const removeCbRef = useRef(onRemoveIndicator);
  removeCbRef.current = onRemoveIndicator;
  const nativeCatalogCbRef = useRef(onNativeIndicatorCatalogChange);
  nativeCatalogCbRef.current = onNativeIndicatorCatalogChange;
  const openIndicatorLibraryCbRef = useRef(onOpenIndicatorLibrary);
  openIndicatorLibraryCbRef.current = onOpenIndicatorLibrary;

  const refreshNativeIndicatorCatalog = (chart: Vela | null) => {
    if (!chart) {
      nativeCatalogCbRef.current?.([]);
      return;
    }
    const activeHandles = chart.indicators();
    void chart.availableNativeIndicators().then((entries) => {
      const nativeEntries = entries
        .filter((entry) => !entry.type.startsWith('deddy.'))
        .map((entry) => {
          const matching = activeHandles.filter((handle) => handle.nativeType === entry.type);
          return {
            type: entry.type,
            title: entry.title,
            supported: entry.supported,
            present: matching.length > 0,
            multiInstance: entry.multiInstance,
            instanceCount: matching.length,
            visible: matching.length > 0 && matching.every((handle) => handle.visible),
          };
        });
      nativeCatalogCbRef.current?.(nativeEntries);
    }).catch(() => {
      nativeCatalogCbRef.current?.([]);
    });
  };
  const [notice, setNotice] = useState<string | null>(null);
  const fitTimersRef = useRef<number[]>([]);

  useImperativeHandle(
    ref,
    () => ({
      resetToDefaultView: () => {
        scheduleAutoFitToVela(chartRef.current, fitTimersRef);
      },
      addNativeIndicator: (type: string) => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.addNativeIndicator(type);
        refreshNativeIndicatorCatalog(chart);
      },
      removeNativeIndicator: (type: string) => {
        const chart = chartRef.current;
        if (!chart) return;
        const handle = chart.indicators().filter((item) => item.nativeType === type).at(-1);
        handle?.remove();
        refreshNativeIndicatorCatalog(chart);
      },
      setNativeIndicatorVisibility: (type: string, visible: boolean) => {
        const chart = chartRef.current;
        if (!chart) return;
        chart.indicators()
          .filter((item) => item.nativeType === type)
          .forEach((item) => item.setVisible(visible));
        refreshNativeIndicatorCatalog(chart);
      },
    }),
    [],
  );

  const syncClassicIndicators = (chart: Vela | null, list: IndicatorInstance[]) => {
    if (!chart) return;
    const synced = syncedClassicRef.current;
    const reverse = velaIdToInstanceRef.current;
    const nextIds = new Set<string>();

    for (const inst of list) {
      nextIds.add(inst.instanceId);
      const paramsKey = JSON.stringify(inst.params ?? {});
      const existing = synced.get(inst.instanceId);

      if (!existing || existing.id !== inst.id) {
        if (existing) {
          reverse.delete(existing.handle.id);
          try {
            existing.handle.remove();
          } catch {
            /* noop */
          }
          synced.delete(inst.instanceId);
        }
        try {
          const handle = chart.addNativeIndicator(classicTypeForId(inst.id), {
            inputs: inst.params,
          });
          synced.set(inst.instanceId, {
            handle,
            id: inst.id,
            paramsKey,
            visible: inst.visible,
          });
          reverse.set(handle.id, inst.instanceId);
          if (!inst.visible) {
            handle.setVisible(false);
          }
        } catch {
          /* skip single failed indicator so others keep rendering */
        }
        continue;
      }

      if (existing.paramsKey !== paramsKey) {
        existing.paramsKey = paramsKey;
        try {
          existing.handle.setInputs(inst.params);
        } catch {
          /* noop */
        }
      }
      if (existing.visible !== inst.visible) {
        existing.visible = inst.visible;
        try {
          existing.handle.setVisible(inst.visible);
        } catch {
          /* noop */
        }
      }
    }

    for (const [instanceId, entry] of synced.entries()) {
      if (nextIds.has(instanceId)) continue;
      reverse.delete(entry.handle.id);
      synced.delete(instanceId);
      try {
        entry.handle.remove();
      } catch {
        /* noop */
      }
    }
  };

  const finSourceId = finInstrument?.sourceId ?? null;
  const finNative = finInstrument?.native ?? null;

  // ---- Mount: bangun workspace Vela satu kali -------------------------------
  useEffect(() => {
    openUnifiedIndicatorLibrary = () => openIndicatorLibraryCbRef.current?.();
    const host = hostRef.current;
    if (!host) return;

    registerDeddyOrdersOverlay();
    registerAllClassicIndicators();
    const unregisterSettings = registerClassicIndicatorSettings((ind: LegendIndicatorInfo) => {
      const classicId = classicIdFromType(ind.nativeType);
      if (!classicId) return;
      const chart = chartRef.current;
      const handle = chart?.indicators().find((h) => h.id === ind.id) ?? null;
      const existingInstanceId = velaIdToInstanceRef.current.get(ind.id) ?? null;
      const params = extractPrimitiveInputs(handle?.inputValues());
      const visible = handle ? handle.visible : true;
      const targetId = openSettingsCbRef.current?.({
        instanceId: existingInstanceId,
        id: classicId,
        params,
        visible,
      });
      if (!existingInstanceId && targetId && handle) {
        const currentEntry = syncedClassicRef.current.get(targetId);
        if (!currentEntry) {
          syncedClassicRef.current.set(targetId, {
            handle,
            id: classicId,
            paramsKey: JSON.stringify(params),
            visible,
          });
          velaIdToInstanceRef.current.set(handle.id, targetId);
        } else if (currentEntry.handle.id !== handle.id) {
          try {
            handle.remove();
          } catch {
            /* noop */
          }
        }
      }
    });
    setDeddyOrderLines(orderLines);

    const market0 = toVelaMarket(symbol, market, finInstrument, timeframe);
    const velaTf0 = terminalTfToVela(timeframe);
    const key0 = makeVelaMarketKey(market0.symbol, velaTf0);
    desiredMarketRef.current = { symbol: market0.symbol, velaTf: velaTf0, key: key0 };
    appliedRef.current = key0;
    syncPersistedVelaMarket(
      DEDDY_VELA_STORAGE_KEY,
      market0.symbol,
      velaTf0,
      inferVelaProviderName(market0.symbol),
    );
    const stopDrawingTypeSync = registerUnifiedDragDrawingTools();
    const ws = new VelaWorkspace(host, {
      layout: false, // satu chart penuh
      symbol: market0.symbol,
      timeframe: velaTf0,
      live: true,
      theme: deddyVelaTheme(),
      providers: {
        binance: () => new BinanceProvider(),
        coinbase: () => new CoinbaseProvider(),
        hyperliquid: () => new HyperliquidProvider(),
        deddy: () => new DeddyFinancialProvider(),
      },
      persist: DEDDY_VELA_STORAGE_KEY,
      drawingToolbar: true,
      drawings: { clearOnSymbolChange: true },
      watermark: true,
      statusline: true,
      bottombar: true,
      volume: true,
      symbolMenuFromKey: true,
      animations: true,
    });
    wsRef.current = ws;

    // Arahkan pencarian simbol utama di dalam Vela (klik topbar/mobile bar/shortcut/ketik huruf)
    // ke pencarian global 21 API yang sama dengan engine Klasik.
    // Input Compare/indikator yang menyertakan `opts.onSelect` tetap memakai picker bawaan Vela.
    const pickerHost = ws as unknown as {
      symbolPicker?: {
        open?: (query?: string, opts?: { onSelect?: (s: string) => void }) => void;
        type?: (text: string) => void;
      };
    };
    const rawPicker = pickerHost.symbolPicker;
    const origOpen = rawPicker?.open?.bind(rawPicker);
    const origType = rawPicker?.type?.bind(rawPicker);
    if (rawPicker && origOpen) {
      rawPicker.open = (query?: string, opts?: { onSelect?: (s: string) => void }) => {
        if (!opts?.onSelect && searchCbRef.current) {
          searchCbRef.current(typeof query === 'string' ? query : '');
          return;
        }
        origOpen(query, opts);
      };
    }
    if (rawPicker && origType) {
      rawPicker.type = (text: string) => {
        if (searchCbRef.current) {
          searchCbRef.current(typeof text === 'string' ? text : '');
          return;
        }
        origType(text);
      };
    }

    let disposed = false;
    let unsubMarket: (() => void) | null = null;
    let unsubVis: (() => void) | null = null;
    let unsubRemoved: (() => void) | null = null;
    let unsubInputs: (() => void) | null = null;
    let unsubNativeAdded: (() => void) | null = null;
    let unsubDrawingCreated: (() => void) | null = null;
    let unsubDrawingStay: (() => void) | null = null;
    let unsubDrawingEdited: (() => void) | null = null;
    let unsubDrawingRemoved: (() => void) | null = null;
    let unsubDrawingHistory: (() => void) | null = null;
    let unsubDrawingGroups: (() => void) | null = null;
    let activeDrawingSymbol = market0.symbol;

    const getLocalDrawingStorage = () => {
      try {
        return window.localStorage;
      } catch {
        return null;
      }
    };
    const persistActiveDrawingDocument = () => {
      const storage = getLocalDrawingStorage();
      if (!storage || !activeDrawingSymbol) return;
      saveDrawingDocument(storage, activeDrawingSymbol, ws.chart.drawings.toJSON());
    };
    const restoreDrawingDocument = (nextSymbol: string) => {
      if (!nextSymbol) return;
      activeDrawingSymbol = nextSymbol;
      const storage = getLocalDrawingStorage();
      if (!storage) return;
      ws.chart.drawings.fromJSON(
        loadOrAdoptDrawingDocument(storage, nextSymbol, ws.chart.drawings.toJSON()),
      );
    };

    const syncBack = (velaSymbol: string, velaTf: string) => {
      if (suppressMarketEventRef.current) return;
      const incomingKey = makeVelaMarketKey(velaSymbol, velaTf);
      if (incomingKey === desiredMarketRef.current.key) return;
      const mapped = fromVelaMarket(velaSymbol);
      if (!mapped) return;
      const tf = velaTfToTerminal(velaTf);
      const canonical = toVelaMarket(mapped.symbol, mapped.market, mapped.finInstrument, tf);
      const canonicalVelaTf = terminalTfToVela(tf);
      const canonicalKey = makeVelaMarketKey(canonical.symbol, canonicalVelaTf);
      desiredMarketRef.current = {
        symbol: canonical.symbol,
        velaTf: canonicalVelaTf,
        key: canonicalKey,
      };
      appliedRef.current = canonicalKey;
      changeCbRef.current?.({ ...mapped, timeframe: tf });
    };

    const forceSwitchToDesired = (chart: Vela) => {
      const target = desiredMarketRef.current;
      if (!target.symbol) return;
      const seq = ++switchSeqRef.current;
      suppressMarketEventRef.current = true;
      appliedRef.current = target.key;
      void chart
        .setMarket({ symbol: target.symbol, timeframe: target.velaTf })
        .then(() => {
          if (disposed || seq !== switchSeqRef.current) return;
          refreshDeddyOrdersOverlay(chart);
          scheduleAutoFitToVela(chart, fitTimersRef);
        })
        .catch((err) => {
          if (disposed || seq !== switchSeqRef.current) return;
          setNotice(
            err instanceof Error
              ? err.message
              : `Gagal memuat ${target.symbol} (${target.velaTf}) di Vela.`,
          );
        })
        .finally(() => {
          if (seq === switchSeqRef.current) {
            suppressMarketEventRef.current = false;
          }
        });
    };

    void ws.chart
      .ready()
      .then(() => {
        if (disposed) return;
        chartRef.current = ws.chart;
        ws.chart.drawings.setClearOnSymbolChange(true);
        ws.chart.drawings.setStayMode(false);
        activeDrawingSymbol = desiredMarketRef.current.symbol || market0.symbol;
        restoreDrawingDocument(activeDrawingSymbol);
        refreshNativeIndicatorCatalog(ws.chart);
        unsubDrawingCreated = ws.chart.on('drawing:created', () => {
          ws.chart.drawings.setStayMode(false);
          ws.chart.drawings.setTool(null);
          persistActiveDrawingDocument();
        });
        unsubDrawingEdited = ws.chart.on('drawing:edited', persistActiveDrawingDocument);
        unsubDrawingRemoved = ws.chart.on('drawing:removed', persistActiveDrawingDocument);
        unsubDrawingHistory = ws.chart.on('drawing:history', persistActiveDrawingDocument);
        unsubDrawingGroups = ws.chart.on('drawing:groups', persistActiveDrawingDocument);
        unsubDrawingStay = ws.chart.on('drawing:stay', (ev) => {
          if (ev.on) ws.chart.drawings.setStayMode(false);
        });
        unsubNativeAdded = ws.chart.on('indicator:added', () => {
          refreshNativeIndicatorCatalog(ws.chart);
        });

        // Sinkron balik: simbol/timeframe dipilih oleh pengguna dari dalam chart Vela → state terminal.
        unsubMarket = ws.chart.on('market:changed', (ev) => {
          const { symbol: nextSymbol, timeframe: nextTf } = ev as {
            symbol: string;
            timeframe: string;
          };
          if (nextSymbol) {
            if (nextSymbol !== activeDrawingSymbol) restoreDrawingDocument(nextSymbol);
            syncBack(nextSymbol, nextTf);
          }
          refreshNativeIndicatorCatalog(ws.chart);
          refreshDeddyOrdersOverlay(ws.chart);
          scheduleAutoFitToVela(ws.chart, fitTimersRef);
        });

        // Sinkron balik visibilitas indikator Klasik dari legend / object tree Vela™.
        unsubVis = ws.chart.on('indicator:visibility', (ev) => {
          refreshNativeIndicatorCatalog(ws.chart);
          const instanceId = velaIdToInstanceRef.current.get(ev.id);
          if (!instanceId) return;
          const entry = syncedClassicRef.current.get(instanceId);
          if (!entry || entry.visible === ev.visible) return;
          entry.visible = ev.visible;
          syncVisCbRef.current?.(instanceId, ev.visible);
        });

        // Sinkron balik hapus indikator Klasik dari legend Vela™.
        unsubRemoved = ws.chart.on('indicator:removed', (ev) => {
          refreshNativeIndicatorCatalog(ws.chart);
          const instanceId = velaIdToInstanceRef.current.get(ev.id);
          if (!instanceId) return;
          velaIdToInstanceRef.current.delete(ev.id);
          syncedClassicRef.current.delete(instanceId);
          removeCbRef.current?.(instanceId);
        });

        // Sinkron balik perubahan input indikator Klasik dari dalam Vela™.
        unsubInputs = ws.chart.on('indicator:inputs', (ev) => {
          const instanceId = velaIdToInstanceRef.current.get(ev.id);
          if (!instanceId) return;
          const entry = syncedClassicRef.current.get(instanceId);
          if (!entry) return;
          const nextParams = extractPrimitiveInputs(entry.handle.inputValues());
          const nextKey = JSON.stringify(nextParams);
          if (entry.paramsKey === nextKey) return;
          entry.paramsKey = nextKey;
          syncParamsCbRef.current?.(instanceId, nextParams);
        });

        // Terminal selalu menjadi sumber kebenaran: jika chart Vela sempat memulihkan
        // simbol berbeda dari prop yang dipilih user, arahkan balik ke target yang tepat.
        const currentSymbol = ws.chart.market?.symbol ?? '';
        const currentTf = String(ws.chart.market?.timeframe ?? '');
        const currentKey = makeVelaMarketKey(currentSymbol, currentTf);
        applyCandleColorsToVela(ws.chart, candleColorsRef.current);
        applyCrosshairToVela(ws.chart, crosshairEnabledRef.current);
        syncClassicIndicators(ws.chart, indicatorsRef.current);
        if (desiredMarketRef.current.symbol && currentKey !== desiredMarketRef.current.key) {
          forceSwitchToDesired(ws.chart);
        } else {
          refreshDeddyOrdersOverlay(ws.chart);
          scheduleAutoFitToVela(ws.chart, fitTimersRef);
        }
      })
      .catch((err) => {
        if (!disposed) {
          setNotice(err instanceof Error ? err.message : 'Vela gagal memuat market awal.');
        }
      });

    let resizeObs: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(() => {
        if (disposed || !chartRef.current) return;
        applyAutoFitToVela(chartRef.current);
      });
      resizeObs.observe(host);
    }

    return () => {
      disposed = true;
      for (const id of fitTimersRef.current) window.clearTimeout(id);
      fitTimersRef.current = [];
      resizeObs?.disconnect();
      if (rawPicker && origOpen) rawPicker.open = origOpen;
      if (rawPicker && origType) rawPicker.type = origType;
      persistActiveDrawingDocument();
      stopDrawingTypeSync();
      try {
        unregisterSettings();
      } catch {
        /* noop */
      }
      try {
        unsubMarket?.();
        unsubVis?.();
        unsubRemoved?.();
        unsubInputs?.();
        unsubNativeAdded?.();
        unsubDrawingCreated?.();
        unsubDrawingStay?.();
        unsubDrawingEdited?.();
        unsubDrawingRemoved?.();
        unsubDrawingHistory?.();
        unsubDrawingGroups?.();
      } catch {
        /* noop */
      }
      syncedClassicRef.current.clear();
      velaIdToInstanceRef.current.clear();
      chartRef.current = null;
      wsRef.current = null;

      openUnifiedIndicatorLibrary = null;
      nativeCatalogCbRef.current?.([]);
      try {
        ws.destroy();
      } catch {
        /* noop */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Sinkron terminal → chart (simbol / market / timeframe) ---------------
  useEffect(() => {
    const ws = wsRef.current;
    const chart = chartRef.current;
    const next = toVelaMarket(symbol, market, finInstrument, timeframe);
    const velaTf = terminalTfToVela(timeframe);
    const key = makeVelaMarketKey(next.symbol, velaTf);
    desiredMarketRef.current = { symbol: next.symbol, velaTf, key };
    setNotice(null);

    if (!ws || !chart) {
      appliedRef.current = key;
      return;
    }
    if (appliedRef.current === key) return;
    appliedRef.current = key;
    const seq = ++switchSeqRef.current;
    suppressMarketEventRef.current = true;
    void ws.chart
      .setMarket({ symbol: next.symbol, timeframe: velaTf })
      .then(() => {
        if (seq !== switchSeqRef.current) return;
        refreshDeddyOrdersOverlay(ws.chart);
        scheduleAutoFitToVela(ws.chart, fitTimersRef);
      })
      .catch((err) => {
        if (seq !== switchSeqRef.current) return;
        setNotice(err instanceof Error ? err.message : `Gagal memuat ${next.symbol} (${timeframe}) di Vela.`);
      })
      .finally(() => {
        if (seq === switchSeqRef.current) {
          suppressMarketEventRef.current = false;
        }
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, market, timeframe, finInstrument, finSourceId, finNative]);

  // ---- Overlay order paper-trading ------------------------------------------
  useEffect(() => {
    setDeddyOrderLines(orderLines);
    const chart = chartRef.current;
    if (chart) refreshDeddyOrdersOverlay(chart);
  }, [orderLines]);

  // ---- Sinkron semua indikator aktif ke Vela™ -------------------------------
  useEffect(() => {
    syncClassicIndicators(chartRef.current, activeIndicators);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndicators]);

  // ---- Sinkron warna candle (body/border/wick) ke Vela™ ---------------------
  useEffect(() => {
    applyCandleColorsToVela(chartRef.current, candleColors);
  }, [candleColors]);

  // ---- Sinkron crosshair ON/OFF ke Vela™ ------------------------------------
  useEffect(() => {
    applyCrosshairToVela(chartRef.current, crosshairEnabled);
  }, [crosshairEnabled]);

  return (
    <div className="absolute inset-0 min-w-0 min-h-0 overflow-hidden rounded-lg sm:rounded-xl border border-white/[0.08] bg-[#0B0B0D]">
      {/* pm-vela-stage: netralkan zoom device-scale shell agar canvas Vela terukur
          1:1 dengan piksel nyata (getBoundingClientRect Vela terpengaruh zoom). */}
      <div ref={hostRef} className="pm-vela-stage absolute inset-0" />
      {notice && (
        <div
          role="status"
          className="absolute bottom-11 left-3 right-3 sm:right-auto sm:max-w-lg z-20 flex items-start gap-2.5 rounded-xl bg-[#121215]/95 border border-[#EAB354]/45 px-3.5 py-2.5 text-xs text-stone-200 shadow-lg backdrop-blur-sm"
        >
          <AlertTriangle className="w-4 h-4 text-[#EAB354] shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1 leading-relaxed">{notice}</div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-stone-400 hover:text-[#F2F0EB] px-1 text-xs font-semibold shrink-0"
            aria-label="Tutup pemberitahuan"
          >
            Tutup
          </button>
        </div>
      )}
    </div>
  );
});

export default VelaChartPanel;
