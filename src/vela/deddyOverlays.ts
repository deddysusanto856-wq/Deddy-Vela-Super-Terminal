/**
 * Deddy ST — overlay chart Vela untuk fitur terminal.
 *
 * `deddy.orders`: native indicator LEGEND-LESS (host-owned overlay) yang
 * menggambar:
 *  - Garis harga order paper-trading yang masih terbuka (entry / TP / SL / LIQ)
 *  - Marker + connector entry→exit untuk closed trade history
 *
 * Data hidup di store modul ini; pemilik UI memanggil setter lalu
 * `refreshDeddyOrdersOverlay(chart)` untuk memicu komputasi ulang.
 */

import { registerNativeIndicator, stableSeriesId, timeframeToMs } from '@luxalgo/vela/plugin';
import {
  type DrawingLabel,
  type NativeIndicatorContext,
  type NativeIndicatorOutput,
  type OHLCV,
  type PriceLine,
  type SeriesPoint,
  type SeriesSpec,
  type Vela,
} from '@luxalgo/vela';

export const DEDDY_ORDERS_TYPE = 'deddy.orders';

export type DeddyOrderLineKind = 'entry' | 'tp' | 'sl' | 'liq';

export interface DeddyOrderLine {
  /** Harga order (entry / TP / SL / likuidasi). */
  price: number;
  /** Label pendek di garis (BUY, SELL, TP, SL, atau LIQ). */
  label?: string;
  /** Warna garis dan label; default mengikuti jenis/sisi order. */
  color?: string;
  side?: 'buy' | 'sell';
  /** Jenis garis order agar likuidasi selalu putus-putus dan styling konsisten. */
  kind?: DeddyOrderLineKind;
  /** Gaya garis eksplisit; default likuidasi = 'dashed'. */
  lineStyle?: 'solid' | 'dashed' | 'dotted';
}

let orderLines: DeddyOrderLine[] = [];

export function setDeddyOrderLines(lines: DeddyOrderLine[]): void {
  orderLines = lines.filter((l) => Number.isFinite(l.price) && l.price > 0);
}

export function getDeddyOrderLines(): DeddyOrderLine[] {
  return orderLines;
}

function toEpochMs(raw: number): number {
  return raw > 10_000_000_000 ? raw : raw * 1000;
}

function toEpochSec(raw: number): number {
  const ms = toEpochMs(raw);
  return Math.floor(ms / 1000);
}

function resolveLineColor(line: DeddyOrderLine): string {
  if (line.color) return line.color;
  if (line.kind === 'liq') return '#EAB354';
  if (line.kind === 'tp') return '#22C58B';
  if (line.kind === 'sl') return '#E5484D';
  return line.side === 'sell' ? '#E5484D' : '#22C58B';
}

function resolveOrderLabel(line: DeddyOrderLine): 'BUY' | 'SELL' | 'LIQ' | 'SL' | 'TP' {
  if (line.kind === 'liq') return 'LIQ';
  if (line.kind === 'sl') return 'SL';
  if (line.kind === 'tp') return 'TP';
  return line.side === 'sell' ? 'SELL' : 'BUY';
}

function resolveLineStyle(line: DeddyOrderLine): 'solid' | 'dashed' | 'dotted' {
  if (line.kind === 'liq' || (line.label ?? '').toUpperCase().includes('LIQ')) {
    return 'dashed';
  }
  if (line.lineStyle) return line.lineStyle;
  if (line.kind === 'entry') return 'solid';
  return 'dashed';
}

/** Hitung jarak waktu antar candle (ms) dari histori bar atau fallback timeframe Vela. */
export function estimateBarStepMs(
  bars: ReadonlyArray<Pick<OHLCV, 'time'>>,
  velaTimeframe?: string,
): number {
  if (bars.length >= 2) {
    const deltas: number[] = [];
    const start = Math.max(1, bars.length - 20);
    for (let i = start; i < bars.length; i++) {
      const dt = toEpochMs(bars[i]!.time) - toEpochMs(bars[i - 1]!.time);
      if (Number.isFinite(dt) && dt > 0) deltas.push(dt);
    }
    if (deltas.length > 0) {
      deltas.sort((a, b) => a - b);
      return deltas[Math.floor(deltas.length / 2)]!;
    }
  }
  if (velaTimeframe) {
    try {
      const tfMs = timeframeToMs(velaTimeframe);
      if (Number.isFinite(tfMs) && tfMs > 0) return tfMs;
    } catch {
      /* fallback below */
    }
  }
  return 60_000;
}

/**
 * Bangun payload overlay order (garis harga open + markers/connectors closed).
 * Diekspor agar dapat diuji secara deterministik.
 */
export function buildDeddyOrderOverlayOutput(
  lines: ReadonlyArray<DeddyOrderLine>,
  bars: ReadonlyArray<Pick<OHLCV, 'time'>>,
  velaTimeframe?: string,
): Pick<NativeIndicatorOutput, 'series' | 'priceLines' | 'labels'> {
  const validLines = lines.filter((l) => Number.isFinite(l.price) && l.price > 0);
  const hasBars = bars.length > 0;
  const lastBarTimeMs = hasBars ? toEpochMs(bars[bars.length - 1]!.time) : 0;
  const barStepMs = hasBars ? estimateBarStepMs(bars, velaTimeframe) : 0;
  const labelTimeMs = hasBars ? lastBarTimeMs + barStepMs : 0;

  const priceLines: PriceLine[] = [];
  const labels: DrawingLabel[] = [];
  const series: SeriesSpec[] = [];

  // --- Open order horizontal lines + labels ---
  validLines.forEach((line, idx) => {
    const color = resolveLineColor(line);
    const lineStyle = resolveLineStyle(line);
    const isLiq = line.kind === 'liq' || (line.label ?? '').toUpperCase().includes('LIQ');
    const shortTitle = resolveOrderLabel(line);

    priceLines.push({
      id: stableSeriesId({
        instanceId: DEDDY_ORDERS_TYPE,
        kind: 'hline',
        title: `${shortTitle}-${idx + 1}`,
        ordinal: idx,
      }),
      paneId: '',
      price: line.price,
      color,
      lineStyle,
      width: isLiq ? 1.5 : 1,
      title: undefined,
    });

    if (hasBars) {
      labels.push({
        id: stableSeriesId({
          instanceId: DEDDY_ORDERS_TYPE,
          kind: 'label',
          title: `${shortTitle}-${idx + 1}`,
          ordinal: idx,
        }),
        paneId: '',
        xloc: 'bar_time',
        x: labelTimeMs,
        y: line.price,
        yloc: 'price',
        text: shortTitle,
        style: 'label_left',
        color,
        size: 'tiny',
        textAlign: 'center',
        fontFamily: 'monospace',
        bold: false,
        overlay: true,
      });
    }
  });

  // Closed-trade markers and entry/exit connectors are intentionally not rendered.
  return { series, priceLines, labels };
}

let registered = false;

/** Daftarkan overlay sekali per halaman (sebelum chart dibuat juga boleh). */
export function registerDeddyOrdersOverlay(): void {
  if (registered) return;
  registered = true;

  registerNativeIndicator({
    type: DEDDY_ORDERS_TYPE,
    title: 'Order Deddy ST',
    shortTitle: 'Orders',
    paneHint: 'price',
    overlay: true,
    legend: false,
    catalog: false,
    inputsSchema: () => [{ key: 'seed', title: 'Seed', type: 'int', defval: 0, min: 0, max: 1_000_000 }],
    defaultInputs: () => ({ seed: 0 }),
    create: () => {
      let ctx: NativeIndicatorContext | null = null;
      let latestBars: ReadonlyArray<OHLCV> = [];

      const compute = () => {
        if (!ctx) return;
        try {
          const fromCtx = ctx.bars();
          if (fromCtx && fromCtx.length > 0) latestBars = fromCtx;
        } catch {
          /* keep previous bars */
        }
        const output = buildDeddyOrderOverlayOutput(
          getDeddyOrderLines(),
          latestBars,
          ctx.timeframe,
        );
        ctx.emit(output);
      };

      return {
        start: (c) => {
          ctx = c;
          compute();
        },
        onBars: compute,
        onViewport: () => {},
        setInputs: compute,
        suspend: () => {},
        resume: compute,
        stop: () => {
          ctx = null;
          latestBars = [];
        },
      };
    },
  });
}

/** Pemicu komputasi ulang overlay pada chart yang sedang jalan. */
export function refreshDeddyOrdersOverlay(chart: Vela): void {
  try {
    const existing = chart
      .indicators()
      .find((h) => h.nativeType === DEDDY_ORDERS_TYPE);
    const seed = Math.floor(Math.random() * 1_000_000);
    if (existing) {
      existing.setInputs({ seed });
    } else {
      chart.addNativeIndicator(DEDDY_ORDERS_TYPE, { inputs: { seed } });
    }
  } catch {
    /* chart belum siap / sedang berpindah pasar — abaikan */
  }
}
