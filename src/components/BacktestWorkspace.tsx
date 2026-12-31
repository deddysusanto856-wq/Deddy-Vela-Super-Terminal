import { useEffect, useMemo, useState } from 'react';
import { Activity, Download, RefreshCw, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react';
import type { Candle, MarketType, Timeframe } from '../types/market';
import type { FinInstrument } from '../services/financialSources';
import { fetchKlines } from '../services/binanceApi';
import { fetchFinCandles } from '../services/financialAdapters';
import {
  runStrategyBacktest,
  type BacktestEquityPoint,
  type StrategyBacktestResult,
  type StrategyBacktestSettings,
} from '../services/strategyBacktest';

interface BacktestWorkspaceProps {
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
  finInstrument: FinInstrument | null;
  seedCandles: Candle[];
}

const LOOKBACK_OPTIONS = [350, 500, 750, 1000];
const inputClass = 'w-full rounded-lg border border-white/10 bg-[#0C0F13] px-3 py-2.5 text-sm text-[#F2F0EB] outline-none transition focus:border-[#D8B36A]/70 focus:ring-1 focus:ring-[#D8B36A]/30';
const muted = 'text-[11px] text-slate-500';
const positive = 'text-emerald-300';
const negative = 'text-rose-300';

function money(value: number, digits = 2): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}

function pct(value: number, digits = 2): string {
  return `${value > 0 ? '+' : ''}${value.toFixed(digits)}%`;
}

function dateLabel(timestamp: number): string {
  return new Date(timestamp * 1000).toLocaleString('id-ID', {
    year: 'numeric', month: 'short', day: '2-digit',
    hour: '2-digit', minute: '2-digit',
  });
}

function ratioLabel(value: number | null): string {
  return value === null || !Number.isFinite(value) ? '—' : value.toFixed(2);
}

function chartPoints(points: BacktestEquityPoint[], width: number, height: number, field: 'equity' | 'drawdownPercent'): string {
  if (!points.length) return '';
  const values = points.map((point) => point[field]);
  let min = Math.min(...values);
  let max = Math.max(...values);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  return values.map((value, index) => {
    const x = (index / Math.max(1, values.length - 1)) * width;
    const y = height - ((value - min) / (max - min)) * height;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
}

function downsample<T>(items: T[], maximum = 160): T[] {
  if (items.length <= maximum) return items;
  const step = (items.length - 1) / (maximum - 1);
  return Array.from({ length: maximum }, (_, index) => items[Math.round(index * step)]);
}

function StatCard({ label, value, hint, tone = 'neutral' }: {
  label: string;
  value: string;
  hint?: string;
  tone?: 'neutral' | 'positive' | 'negative' | 'gold';
}) {
  const valueClass = tone === 'positive' ? positive
    : tone === 'negative' ? negative
      : tone === 'gold' ? 'text-[#E7C17D]' : 'text-[#F2F0EB]';
  return (
    <div className="min-w-0 rounded-xl border border-white/[0.075] bg-[#11151B] p-3 sm:p-4">
      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{label}</div>
      <div className={`mt-2 truncate text-xl font-semibold tabular-nums sm:text-2xl ${valueClass}`}>{value}</div>
      {hint ? <div className="mt-1 truncate text-[10px] text-slate-500">{hint}</div> : null}
    </div>
  );
}

function EquityChart({ result }: { result: StrategyBacktestResult }) {
  const points = useMemo(() => downsample(result.equityCurve), [result.equityCurve]);
  const width = 720;
  const height = 180;
  const equityLine = chartPoints(points, width, height, 'equity');
  const drawdownLine = chartPoints(points, width, height, 'drawdownPercent');
  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <div className="rounded-xl border border-white/[0.075] bg-[#11151B] p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-[#F2F0EB]">Equity curve</div>
            <div className={muted}>Saldo berdasarkan mark-to-market setiap candle</div>
          </div>
          <span className="text-[10px] text-emerald-300">BALANCE</span>
        </div>
        <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full" role="img" aria-label="Grafik pertumbuhan equity backtest">
          {[0, 1, 2, 3].map((line) => <line key={line} x1="0" x2={width} y1={(height / 3) * line} y2={(height / 3) * line} stroke="rgba(255,255,255,.07)" strokeDasharray="3 5" />)}
          <polyline points={equityLine} fill="none" stroke="#56C49A" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        <div className="mt-2 flex justify-between text-[10px] text-slate-500">
          <span>{dateLabel(result.firstTime)}</span>
          <span>{dateLabel(result.lastTime)}</span>
        </div>
      </div>
      <div className="rounded-xl border border-white/[0.075] bg-[#11151B] p-3 sm:p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold text-[#F2F0EB]">Drawdown curve</div>
            <div className={muted}>Penurunan equity dari puncak sebelumnya</div>
          </div>
          <span className="text-[10px] text-rose-300">DRAWDOWN</span>
        </div>
        <svg viewBox={`0 0 ${width} ${height}`} className="h-40 w-full" role="img" aria-label="Grafik drawdown backtest">
          {[0, 1, 2, 3].map((line) => <line key={line} x1="0" x2={width} y1={(height / 3) * line} y2={(height / 3) * line} stroke="rgba(255,255,255,.07)" strokeDasharray="3 5" />)}
          <polyline points={drawdownLine} fill="none" stroke="#E07882" strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
        <div className="mt-2 flex justify-between text-[10px] text-slate-500">
          <span>0% drawdown</span>
          <span>Max DD {result.maxDrawdownPercent.toFixed(2)}%</span>
        </div>
      </div>
    </div>
  );
}

function exportReportJson(result: StrategyBacktestResult): void {
  const payload = {
    generatedAt: new Date().toISOString(),
    algorithm: 'Auto Trend Strategy · EMA 9/21/50/200 · RSI 14 · ADX 14 · ATR 14',
    executionModel: 'Signal at closed candle; entry next candle open; stop-first when SL and TP touch the same OHLC candle.',
    metrics: {
      initialCapital: result.initialCapital,
      finalEquity: result.finalEquity,
      netProfit: result.netProfit,
      totalReturnPercent: result.totalReturnPercent,
      benchmarkReturnPercent: result.benchmarkReturnPercent,
      totalTrades: result.totalTrades,
      wins: result.wins,
      losses: result.losses,
      winRatePercent: result.winRatePercent,
      profitFactor: result.profitFactor,
      expectancyR: result.expectancyR,
      maxDrawdownUsd: result.maxDrawdownUsd,
      maxDrawdownPercent: result.maxDrawdownPercent,
      sharpeRatio: result.sharpeRatio,
      sortinoRatio: result.sortinoRatio,
      annualizedReturnPercent: result.annualizedReturnPercent,
      calmarRatio: result.calmarRatio,
      recoveryFactor: result.recoveryFactor,
      commissionFees: result.commissionFees,
      executionCosts: result.executionCosts,
      tradesPerDay: result.tradesPerDay,
      longTrades: result.longTrades,
      shortTrades: result.shortTrades,
    },
    settings: result.settings,
    trades: result.trades,
    equityCurve: result.equityCurve,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `backtest-${result.symbol}-${result.timeframe}-report.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function exportTradesCsv(result: StrategyBacktestResult): void {
  const headers = [
    'id', 'side', 'entry_time_utc', 'exit_time_utc', 'entry_price', 'exit_price',
    'quantity', 'stop_loss', 'take_profit', 'gross_pnl_usd', 'commission_usd',
    'execution_costs_usd', 'net_pnl_usd', 'net_R', 'return_percent', 'bars_held', 'exit_reason',
  ];
  const rows = result.trades.map((trade) => [
    trade.id, trade.side, new Date(trade.entryTime * 1000).toISOString(),
    new Date(trade.exitTime * 1000).toISOString(), trade.entryPrice, trade.exitPrice,
    trade.quantity, trade.stopLoss, trade.takeProfit, trade.grossPnl,
    trade.commissionFees, trade.executionCosts, trade.netPnl, trade.netR,
    trade.returnPercent, trade.barsHeld, trade.exitReason,
  ]);
  const csv = [headers, ...rows].map((row) =>
    row.map((cell) => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(','),
  ).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `backtest-${result.symbol}-${result.timeframe}-trades.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function BacktestWorkspace({
  symbol,
  market,
  timeframe,
  finInstrument,
  seedCandles,
}: BacktestWorkspaceProps) {
  const [lookback, setLookback] = useState(1000);
  const [initialCapital, setInitialCapital] = useState('10000');
  const [riskPercent, setRiskPercent] = useState('0.30');
  const [leverage, setLeverage] = useState('2');
  const [commissionPercent, setCommissionPercent] = useState('0.05');
  const [spreadBps, setSpreadBps] = useState('2');
  const [slippageBps, setSlippageBps] = useState('1');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceLabel, setSourceLabel] = useState('Belum ada data backtest');
  const [result, setResult] = useState<StrategyBacktestResult | null>(null);
  const [runId, setRunId] = useState(0);

  useEffect(() => {
    setResult(null);
    setError(null);
    setSourceLabel('Aset atau timeframe berubah; jalankan ulang backtest.');
  }, [symbol, market, timeframe, finInstrument?.sourceId, finInstrument?.native]);

  const contextLabel = `${symbol} · ${market.toUpperCase()} · ${timeframe}`;
  const selectedSource = finInstrument?.sourceId ?? 'Binance Public API';

  const runBacktest = async () => {
    setRunning(true);
    setError(null);
    setResult(null);
    try {
      let candles: Candle[] = [];
      let label = selectedSource;
      try {
        if (finInstrument) {
          candles = await fetchFinCandles(finInstrument, timeframe, lookback);
          label = `${finInstrument.sourceId} · ${finInstrument.native}`;
        } else {
          candles = await fetchKlines(symbol, timeframe, market, lookback, undefined, true);
          label = market === 'futures' ? 'Binance USDⓈ-M Futures REST' : 'Binance Spot REST';
        }
      } catch (cause) {
        if (seedCandles.length < 214) throw cause;
        candles = seedCandles.slice(-lookback);
        label = 'Local chart history fallback · refresh API unavailable';
      }

      if (candles.length < 214 && seedCandles.length >= 214) {
        candles = seedCandles.slice(-lookback);
        label += ' · local chart history fallback';
      }
      const settings: StrategyBacktestSettings = {
        symbol,
        market,
        timeframe,
        initialCapital: Number(initialCapital),
        riskPercent: Number(riskPercent),
        leverage: Number(leverage),
        commissionPercent: Number(commissionPercent),
        spreadBps: Number(spreadBps),
        slippageBps: Number(slippageBps),
      };
      const output = runStrategyBacktest(candles, settings);
      setResult(output);
      setSourceLabel(label);
      setRunId((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Backtest gagal dijalankan.');
      setSourceLabel(selectedSource);
    } finally {
      setRunning(false);
    }
  };

  const inputStats: Array<{ label: string; value: string; hint: string; tone?: 'neutral' | 'positive' | 'negative' | 'gold' }> = [
    { label: 'Trade', value: String(result?.totalTrades ?? 0), hint: result ? `${result.wins} menang · ${result.losses} kalah` : 'Jumlah posisi selesai' },
    { label: 'Win rate', value: result ? `${result.winRatePercent.toFixed(2)}%` : '—', hint: 'Persentase transaksi profit', tone: result ? (result.winRatePercent >= 50 ? 'positive' : 'negative') : 'neutral' },
    { label: 'Profit factor', value: result ? ratioLabel(result.profitFactor) : '—', hint: 'Gross profit ÷ gross loss', tone: !result ? 'neutral' : result.profitFactor !== null && result.profitFactor >= 1 ? 'positive' : 'negative' },
    { label: 'Net P&L', value: result ? money(result.netProfit) : '—', hint: result ? pct(result.totalReturnPercent) : 'Setelah biaya transaksi', tone: result ? (result.netProfit >= 0 ? 'positive' : 'negative') : 'neutral' },
    { label: 'Max drawdown', value: result ? `${result.maxDrawdownPercent.toFixed(2)}%` : '—', hint: result ? money(result.maxDrawdownUsd) : 'Dari equity peak ke trough', tone: 'negative' as const },
    { label: 'Expectancy', value: result ? `${result.expectancyR.toFixed(3)}R` : '—', hint: 'Rata-rata hasil bersih per trade', tone: result ? (result.expectancyR >= 0 ? 'positive' : 'negative') : 'neutral' },
  ];

  return (
    <main className="flex h-full min-h-0 w-full flex-col overflow-y-auto bg-[#090B0E] text-[#F2F0EB]">
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-[#0B0D11]/95 px-4 py-4 backdrop-blur sm:px-6">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[10px] font-bold tracking-[0.2em] text-[#DDBB77]">
            <Activity size={14} /> STRATEGY BACKTEST LAB
          </div>
          <h1 className="mt-1 text-lg font-semibold sm:text-xl">Backtest Engine</h1>
          <p className="mt-0.5 text-xs text-slate-500">Uji algoritma pada candle historis dengan biaya transaksi dan statistik risiko.</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-300">{contextLabel}</span>
          {result ? (
            <>
              <button type="button" onClick={() => exportReportJson(result)} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06]">
                <Download size={14} /> JSON Report
              </button>
              <button type="button" onClick={() => exportTradesCsv(result)} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/[0.06]">
                <Download size={14} /> CSV Trades
              </button>
            </>
          ) : null}
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1500px] flex-col gap-4 p-4 sm:gap-5 sm:p-6">
        <section className="grid gap-4 xl:grid-cols-[minmax(280px,350px)_minmax(0,1fr)]">
          <div className="rounded-2xl border border-white/[0.08] bg-[#101318] p-4 sm:p-5">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Konfigurasi pengujian</h2>
                <p className={`${muted} mt-1`}>Parameter simulasi dapat diubah.</p>
              </div>
              <span className="rounded-md border border-[#DDBB77]/20 bg-[#DDBB77]/[0.08] px-2 py-1 text-[9px] font-semibold tracking-wider text-[#E7C17D]">AUTO TREND</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2">
                <span className="mb-1.5 block text-[10px] text-slate-400">Riwayat candle</span>
                <select className={inputClass} value={lookback} onChange={(event) => setLookback(Number(event.target.value))}>
                  {LOOKBACK_OPTIONS.map((value) => <option key={value} value={value}>{value.toLocaleString('en-US')} candle</option>)}
                </select>
              </label>
              <label>
                <span className="mb-1.5 block text-[10px] text-slate-400">Modal awal (USD)</span>
                <input className={inputClass} type="number" min="1" max="1000000000" step="100" value={initialCapital} onChange={(event) => setInitialCapital(event.target.value)} />
              </label>
              <label>
                <span className="mb-1.5 block text-[10px] text-slate-400">Risiko / trade (%)</span>
                <input className={inputClass} type="number" min="0.01" max="5" step="0.05" value={riskPercent} onChange={(event) => setRiskPercent(event.target.value)} />
              </label>
              <label>
                <span className="mb-1.5 block text-[10px] text-slate-400">Leverage</span>
                <input className={inputClass} type="number" min="1" max="100" step="1" value={leverage} onChange={(event) => setLeverage(event.target.value)} />
              </label>
              <label>
                <span className="mb-1.5 block text-[10px] text-slate-400">Komisi per sisi (%)</span>
                <input className={inputClass} type="number" min="0" max="2" step="0.01" value={commissionPercent} onChange={(event) => setCommissionPercent(event.target.value)} />
              </label>
              <label>
                <span className="mb-1.5 block text-[10px] text-slate-400">Spread (bps)</span>
                <input className={inputClass} type="number" min="0" max="500" step="0.5" value={spreadBps} onChange={(event) => setSpreadBps(event.target.value)} />
              </label>
              <label>
                <span className="mb-1.5 block text-[10px] text-slate-400">Slippage (bps)</span>
                <input className={inputClass} type="number" min="0" max="500" step="0.5" value={slippageBps} onChange={(event) => setSlippageBps(event.target.value)} />
              </label>
            </div>
            <button
              type="button"
              onClick={runBacktest}
              disabled={running}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#D7B36E] to-[#B98C43] px-4 py-3 text-sm font-bold text-[#17130C] shadow-[0_8px_24px_rgba(190,146,73,.16)] transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60"
            >
              {running ? <RefreshCw size={16} className="animate-spin" /> : <Activity size={16} />}
              {running ? 'Menjalankan simulasi...' : 'Jalankan Backtest'}
            </button>
            <div className="mt-3 flex items-start gap-2 rounded-lg border border-white/[0.07] bg-white/[0.025] p-3">
              <ShieldCheck size={15} className="mt-0.5 shrink-0 text-emerald-300" />
              <p className="text-[10px] leading-relaxed text-slate-400">
                Simulasi memakai candle tertutup, entry pada open candle berikutnya, stop-first bila SL dan TP tersentuh pada candle yang sama, serta estimasi komisi, spread, dan slippage.
              </p>
            </div>
            {error ? <div role="alert" className="mt-3 rounded-lg border border-rose-400/20 bg-rose-400/[0.06] p-3 text-xs leading-relaxed text-rose-200">{error}</div> : null}
          </div>

          <div className="flex min-w-0 flex-col gap-4">
            <div className="rounded-2xl border border-white/[0.08] bg-[#101318] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Algoritma yang diuji</h2>
                  <p className={`${muted} mt-1`}>Auto Strategy yang sama dengan panel eksekusi paper.</p>
                </div>
                <span className="text-[10px] text-slate-500">{runId ? `Run #${runId}` : 'Belum dijalankan'}</span>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ['Trend filter', 'EMA 9 / 21 / 50 / 200'],
                  ['Momentum', 'RSI 14 + ADX 14'],
                  ['Volatilitas', 'ATR 14 · SL 1,4 ATR'],
                  ['Target', 'Risk : Reward 1 : 2'],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border border-white/[0.06] bg-[#0B0E12] p-3">
                    <div className="text-[9px] uppercase tracking-wider text-slate-500">{label}</div>
                    <div className="mt-1 text-xs font-semibold text-slate-200">{value}</div>
                  </div>
                ))}
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3">
                <div className="rounded-lg bg-white/[0.025] px-3 py-2">
                  <div className="text-[9px] text-slate-500">DIVERGENCE</div>
                  <div className="mt-1 text-xs text-slate-200">Hanya searah tren EMA 200</div>
                </div>
                <div className="rounded-lg bg-white/[0.025] px-3 py-2">
                  <div className="text-[9px] text-slate-500">RISK MODEL</div>
                  <div className="mt-1 text-xs text-slate-200">Risk-based sizing + margin cap</div>
                </div>
                <div className="rounded-lg bg-white/[0.025] px-3 py-2">
                  <div className="text-[9px] text-slate-500">DATA PROVIDER</div>
                  <div className="mt-1 truncate text-xs text-slate-200">{sourceLabel}</div>
                </div>
              </div>
            </div>
            <div className="rounded-2xl border border-white/[0.08] bg-[#101318] p-4 sm:p-5">
              <div className="text-sm font-semibold">Cakupan data</div>
              {result ? (
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <div><div className={muted}>Jumlah candle</div><div className="mt-1 text-lg font-semibold tabular-nums">{result.candleCount.toLocaleString('en-US')}</div></div>
                  <div><div className={muted}>Mulai data</div><div className="mt-1 text-xs font-medium">{dateLabel(result.firstTime)}</div></div>
                  <div><div className={muted}>Akhir data</div><div className="mt-1 text-xs font-medium">{dateLabel(result.lastTime)}</div></div>
                </div>
              ) : (
                <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-400">
                  Backtest menarik candle historis terbaru untuk aset dan timeframe yang sedang dipilih. Maksimum data per pengujian mengikuti batas penyedia, hingga 1.000 candle pada Binance. Statistik baru muncul setelah simulasi selesai.
                </p>
              )}
            </div>
          </div>
        </section>

        {result ? (
          <>
            <section>
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold">Ringkasan performa</h2>
                  <p className={muted}>Hasil bersih setelah komisi, spread, dan slippage.</p>
                </div>
                <div className="hidden items-center gap-2 text-[10px] text-slate-500 sm:flex"><span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> BACKTEST COMPLETED</div>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
                {inputStats.map((item) => <StatCard key={item.label} {...item} />)}
              </div>
            </section>

            <EquityChart result={result} />

            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-xl border border-white/[0.075] bg-[#11151B] p-4">
                <h3 className="text-sm font-semibold">Statistik risiko & return</h3>
                <div className="mt-3 grid grid-cols-2 gap-x-5 gap-y-3">
                  {[
                    ['Modal awal', money(result.initialCapital)],
                    ['Equity akhir', money(result.finalEquity)],
                    ['Gross profit', money(result.grossProfit)],
                    ['Gross loss', money(result.grossLoss)],
                    ['Avg. win', money(result.averageWin)],
                    ['Avg. loss', money(result.averageLoss)],
                    ['Expectancy', `${result.expectancyR.toFixed(3)}R`],
                    ['Recovery factor', ratioLabel(result.recoveryFactor)],
                    ['Sharpe (daily)', ratioLabel(result.sharpeRatio)],
                    ['Sortino (daily)', ratioLabel(result.sortinoRatio)],
                    ['Annualized return*', pct(result.annualizedReturnPercent)],
                    ['Calmar ratio*', ratioLabel(result.calmarRatio)],
                    ['Profit factor', ratioLabel(result.profitFactor)],
                    ['Benchmark buy & hold', pct(result.benchmarkReturnPercent)],
                    ['Komisi total', money(result.commissionFees)],
                    ['Spread + slippage', money(result.executionCosts)],
                    ['Rata-rata durasi', `${result.averageBarsHeld.toFixed(1)} candle`],
                    ['Time in market', `${result.timeInMarketPercent.toFixed(1)}%`],
                    ['Trade per hari', result.tradesPerDay.toFixed(2)],
                    ['Periode data', `${result.elapsedDays.toFixed(2)} hari`],
                  ].map(([label, value]) => (
                    <div key={label} className="flex min-w-0 items-center justify-between gap-2 border-b border-white/[0.05] pb-2">
                      <span className="truncate text-[10px] text-slate-500">{label}</span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-200">{value}</span>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[9px] leading-relaxed text-slate-500">* Annualized return, Sharpe, Sortino, dan Calmar dihitung dari sampel historis pendek; nilainya tidak stabil pada periode yang singkat.</p>
              </div>

              <div className="rounded-xl border border-white/[0.075] bg-[#11151B] p-4">
                <h3 className="text-sm font-semibold">Analisis arah transaksi</h3>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-emerald-400/15 bg-emerald-400/[0.04] p-3">
                    <div className="flex items-center gap-2 text-[10px] font-semibold text-emerald-300"><TrendingUp size={14} /> LONG</div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums">{result.longTrades}</div>
                    <div className="mt-1 text-[10px] text-slate-500">Win rate {result.longWinRatePercent.toFixed(2)}%</div>
                  </div>
                  <div className="rounded-lg border border-rose-400/15 bg-rose-400/[0.04] p-3">
                    <div className="flex items-center gap-2 text-[10px] font-semibold text-rose-300"><TrendingDown size={14} /> SHORT</div>
                    <div className="mt-2 text-2xl font-semibold tabular-nums">{result.shortTrades}</div>
                    <div className="mt-1 text-[10px] text-slate-500">Win rate {result.shortWinRatePercent.toFixed(2)}%</div>
                  </div>
                </div>
                <div className="mt-4 space-y-3">
                  <div>
                    <div className="mb-1 flex justify-between text-[10px] text-slate-400"><span>WIN</span><span>{result.wins} / {result.totalTrades}</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-white/[0.07]"><div className="h-full rounded-full bg-emerald-400" style={{ width: `${result.totalTrades ? result.wins / result.totalTrades * 100 : 0}%` }} /></div>
                  </div>
                  <div>
                    <div className="mb-1 flex justify-between text-[10px] text-slate-400"><span>LOSS</span><span>{result.losses} / {result.totalTrades}</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-white/[0.07]"><div className="h-full rounded-full bg-rose-400" style={{ width: `${result.totalTrades ? result.losses / result.totalTrades * 100 : 0}%` }} /></div>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3">
                  <div><div className={muted}>Best trade</div><div className={`mt-1 text-sm font-semibold tabular-nums ${positive}`}>{result.bestTrade ? money(result.bestTrade.netPnl) : '—'}</div></div>
                  <div><div className={muted}>Worst trade</div><div className={`mt-1 text-sm font-semibold tabular-nums ${negative}`}>{result.worstTrade ? money(result.worstTrade.netPnl) : '—'}</div></div>
                </div>
              </div>
            </section>

            <section className="overflow-hidden rounded-xl border border-white/[0.075] bg-[#11151B]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3">
                <div>
                  <h3 className="text-sm font-semibold">Riwayat transaksi backtest</h3>
                  <p className={muted}>Semua posisi hasil simulasi · {result.totalTrades} transaksi</p>
                </div>
                <div className="flex gap-2"><button type="button" onClick={() => exportReportJson(result)} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-[10px] font-semibold text-slate-200 hover:bg-white/[0.06]"><Download size={13} /> JSON</button><button type="button" onClick={() => exportTradesCsv(result)} className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-[10px] font-semibold text-slate-200 hover:bg-white/[0.06]"><Download size={13} /> CSV</button></div>
              </div>
              {result.trades.length ? (
                <div className="max-h-[520px] overflow-auto">
                  <table className="min-w-[980px] w-full text-left text-[10px]">
                    <thead className="sticky top-0 z-10 bg-[#0B0E12] text-slate-500">
                      <tr>{['#','Side','Entry','Exit','Qty','Net P&L','R multiple','Holding','Exit reason'].map((title) => <th key={title} className="px-3 py-3 font-semibold">{title}</th>)}</tr>
                    </thead>
                    <tbody>
                      {result.trades.slice().reverse().map((trade) => (
                        <tr key={trade.id} className="border-t border-white/[0.045] text-slate-300 hover:bg-white/[0.025]">
                          <td className="px-3 py-2.5 tabular-nums text-slate-500">{trade.id}</td>
                          <td className={`px-3 py-2.5 font-semibold ${trade.side === 'LONG' ? positive : negative}`}>{trade.side}</td>
                          <td className="px-3 py-2.5"><div>{dateLabel(trade.entryTime)}</div><div className="text-slate-500 tabular-nums">{trade.entryPrice}</div></td>
                          <td className="px-3 py-2.5"><div>{dateLabel(trade.exitTime)}</div><div className="text-slate-500 tabular-nums">{trade.exitPrice}</div></td>
                          <td className="px-3 py-2.5 tabular-nums">{trade.quantity.toFixed(6)}</td>
                          <td className={`px-3 py-2.5 font-semibold tabular-nums ${trade.netPnl >= 0 ? positive : negative}`}>{money(trade.netPnl)}</td>
                          <td className={`px-3 py-2.5 tabular-nums ${trade.netR >= 0 ? positive : negative}`}>{trade.netR.toFixed(3)}R</td>
                          <td className="px-3 py-2.5 tabular-nums">{trade.barsHeld} bars</td>
                          <td className="px-3 py-2.5 text-slate-400">{trade.exitReason.replaceAll('_', ' ')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-8 text-center text-xs text-slate-500">Tidak ada sinyal yang memenuhi filter dalam periode ini.</div>
              )}
            </section>
          </>
        ) : (
          <div className="rounded-2xl border border-dashed border-white/[0.12] bg-[#101318]/60 p-8 text-center sm:p-12">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#DDBB77]/20 bg-[#DDBB77]/[0.06] text-[#E7C17D]"><Activity size={22} /></div>
            <h2 className="mt-4 text-base font-semibold">Belum ada hasil backtest</h2>
            <p className="mx-auto mt-2 max-w-lg text-xs leading-relaxed text-slate-500">Atur modal, risk, dan biaya transaksi lalu jalankan pengujian. Sistem akan menghitung seluruh sinyal historis, mensimulasikan entry/exit berikut biaya, kemudian menampilkan equity curve dan statistik lengkap.</p>
          </div>
        )}
        <div className="pb-4 text-center text-[9px] leading-relaxed text-slate-600">
          Hasil backtest bersifat historis dan simulatif. OHLC candle tidak mengungkap urutan tick; bila SL dan TP tersentuh di candle yang sama, simulasi mengasumsikan SL lebih dahulu. Biaya dan kualitas eksekusi nyata dapat berbeda.
        </div>
      </div>
    </main>
  );
}
