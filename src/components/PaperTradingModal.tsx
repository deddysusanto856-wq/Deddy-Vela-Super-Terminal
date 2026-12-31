import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  History,
  ListChecks,
  Pencil,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatPrice, getSyncedBinanceNowMs } from '../services/binanceApi';
import { PanelLoadVeil, useEscapeToClose, usePanelBoot } from './PanelLoadVeil';
import { OrderBookPanel } from './OrderBookPanel';
import {
  DEFAULT_PAPER_BALANCE,
  MAX_MULTI_POSITIONS_PER_SUBMIT,
  PAPER_STATS_TIMEFRAMES,
  aggregateOpenOrders,
  buildDailyPnlCalendarMonth,
  computeDailyProfitLossCounts,
  computeCrossMarginLiquidationPrice,
  createPaperOrder,
  computeMaxPositionsByMargin,
  computeOrderPnl,
  computeOrdersProjectedPnl,
  computePaperTradingStats,
  computeUnrealizedPnl,
  filterClosedOrdersByDate,
  filterClosedOrdersByMonth,
  filterClosedOrdersByMonthWeek,
  filterClosedOrdersByTimeframe,
  filterClosedOrdersByYear,
  getPaperAssetKey,
  getWitaDateString,
  getWitaMonthString,
  getWitaYearString,
  shiftWitaMonthString,
} from '../services/paperTradingEngine';
import type { MarketType } from '../types/market';
import type {
  PaperOrder,
  PaperOrderSide,
  PaperStatsTimeframe,
} from '../types/paperTrading';
import {
  MAX_PAPER_LEVERAGE,
  validateBalanceTransaction,
  validateOpenPaperOrderInput,
  validatePaperBalanceUpdate,
  validateTargetsForOrdersDetailed,
  validateWitaCalendarInput,
} from '../validation/index';

interface PaperTradingModalProps {
  isOpen: boolean;
  initialTab?: ModalTab;
  fullScreen?: boolean;
  workspaceMode?: 'trade' | 'history';
  onClose: () => void;
  symbol: string;
  market: MarketType;
  sourceId?: string;
  finNative?: string;
  isReferencePricing?: boolean;
  currentPrice: number;
  pricePrecision: number;
  balance: number;
  initialBalance: number;
  orders: PaperOrder[];
  livePrices: Record<string, number>;
  onUpdateBalance: (
    newBalance: number,
    resetInitial?: boolean,
    explicitInitialBalance?: number,
    auditAction?: string,
    auditDetails?: string
  ) => void;
  onOpenOrder: (params: {
    symbol: string;
    market: MarketType;
    side: PaperOrderSide;
    lots: number;
    count?: number;
    leverage: number;
    entryPrice: number;
    takeProfit: number | null;
    stopLoss: number | null;
    sourceId?: string;
    finNative?: string;
  }) => void;
  onCloseOrder: (orderId: string, exitPrice: number) => void;
  onCloseAllOrders: () => void;
  onUpdateOrderTargets: (
    orderId: string,
    takeProfit: number | null,
    stopLoss: number | null
  ) => void;
  onUpdateAssetOrderTargets: (
    targetSymbol: string,
    targetMarket: MarketType,
    takeProfit: number | null | undefined,
    stopLoss: number | null | undefined,
    sideFilter?: PaperOrderSide | 'ALL',
    sourceId?: string
  ) => void;
  onSelectChartAsset: (
    symbol: string,
    market: MarketType,
    sourceId?: string,
    finNative?: string,
  ) => void;
}

type ModalTab = 'running' | 'history' | 'stats';

function formatUsd(val: number, signed = false): string {
  if (!Number.isFinite(val)) return '$0.00';
  const abs = Math.abs(val);
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (signed) {
    if (val > 0) return `+$${formatted}`;
    if (val < 0) return `-$${formatted}`;
  }
  return val < 0 ? `-$${formatted}` : `$${formatted}`;
}

function formatCompactUsd(val: number): string {
  if (!Number.isFinite(val) || val === 0) return '$0';
  const sign = val > 0 ? '+' : '-';
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  if (abs >= 100) return `${sign}$${abs.toFixed(0)}`;
  return `${sign}$${abs.toFixed(2)}`;
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function formatMonthLabelId(monthStr: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthStr.trim());
  if (!m) return monthStr;
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${MONTH_NAMES_ID[monthIdx]} ${m[1]}`;
}

function formatDateLabelId(dateStr: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!m) return dateStr;
  const monthIdx = Math.max(0, Math.min(11, Number(m[2]) - 1));
  return `${Number(m[3])} ${MONTH_NAMES_ID[monthIdx].slice(0, 3)} ${m[1]}`;
}

function formatQty(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return '0';
  if (qty >= 1000) return qty.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (qty >= 1) return qty.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return qty.toLocaleString('en-US', { maximumFractionDigits: 6 });
}

function formatWitaDateTime(ms: number | null): string {
  if (!ms || !Number.isFinite(ms)) return '-';
  const wita = new Date(ms + 8 * 3600 * 1000);
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  const dd = pad(wita.getUTCDate());
  const mm = pad(wita.getUTCMonth() + 1);
  const hh = pad(wita.getUTCHours());
  const min = pad(wita.getUTCMinutes());
  return `${dd}/${mm} ${hh}:${min} WITA`;
}

function formatDuration(openedAtMs: number, closedAtMs: number | null): string {
  if (!closedAtMs || closedAtMs <= openedAtMs) return '< 1m';
  const sec = Math.floor((closedAtMs - openedAtMs) / 1000);
  if (sec < 60) return `${sec}d`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const hrs = Math.floor(min / 60);
  const remMin = min % 60;
  if (hrs < 24) return `${hrs}j ${remMin}m`;
  const days = Math.floor(hrs / 24);
  return `${days}h ${hrs % 24}j`;
}

function formatCloseReason(reason: PaperOrder['closeReason']): string {
  switch (reason) {
    case 'TP':
      return 'Take Profit';
    case 'SL':
      return 'Stop Loss';
    case 'LIQ':
      return 'Likuidasi';
    case 'MANUAL':
      return 'Manual';
    default:
      return 'Open';
  }
}

export const PaperTradingModal: React.FC<PaperTradingModalProps> = ({
  isOpen,
  initialTab = 'running',
  fullScreen = false,
  workspaceMode,
  onClose,
  symbol,
  market,
  sourceId,
  finNative,
  isReferencePricing = false,
  currentPrice,
  pricePrecision,
  balance,
  initialBalance,
  orders,
  livePrices,
  onUpdateBalance,
  onOpenOrder,
  onCloseOrder,
  onCloseAllOrders,
  onUpdateOrderTargets,
  onUpdateAssetOrderTargets,
  onSelectChartAsset,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>(initialTab);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(workspaceMode === 'history' ? 'history' : workspaceMode === 'trade' ? 'running' : initialTab);
  }, [isOpen, initialTab, workspaceMode]);

  // Cashier (Tambah Saldo Simulasi / Kurangi Saldo Simulasi / Manual Balance) state
  const [cashierMode, setCashierMode] = useState<'deposit' | 'withdraw' | 'manual' | null>(null);
  const [balanceDraft, setBalanceDraft] = useState<string>(() => String(balance));
  const [txAmountDraft, setTxAmountDraft] = useState<string>('1000');
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [balanceNotice, setBalanceNotice] = useState<string | null>(null);

  // Order entry state (1 lot = asset price at that time)
  const [side, setSide] = useState<PaperOrderSide>('LONG');
  const [lotDraft, setLotDraft] = useState<string>('1');
  const [positionCountDraft, setPositionCountDraft] = useState<string>('1');
  const [leverage, setLeverage] = useState<number>(market === 'futures' ? 10 : 1);
  const [leverageDraft, setLeverageDraft] = useState<string>(() =>
    String(market === 'futures' ? 10 : 1)
  );
  const [tpDraft, setTpDraft] = useState<string>('');
  const [slDraft, setSlDraft] = useState<string>('');
  const [orderError, setOrderError] = useState<string | null>(null);
  const [orderSuccessMsg, setOrderSuccessMsg] = useState<string | null>(null);

  // Inline TP/SL edit state for running orders
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [editTpDraft, setEditTpDraft] = useState<string>('');
  const [editSlDraft, setEditSlDraft] = useState<string>('');
  const [editTargetError, setEditTargetError] = useState<string | null>(null);

  // Bulk TP/SL edit state for same-asset running orders
  const [isBulkEditOpen, setIsBulkEditOpen] = useState(false);
  const [bulkAssetKey, setBulkAssetKey] = useState<string>('');
  const [bulkSideFilter, setBulkSideFilter] = useState<'ALL' | PaperOrderSide>('ALL');
  const [bulkTpDraft, setBulkTpDraft] = useState<string>('');
  const [bulkSlDraft, setBulkSlDraft] = useState<string>('');
  const [bulkClearTp, setBulkClearTp] = useState(false);
  const [bulkClearSl, setBulkClearSl] = useState(false);
  const [bulkTargetError, setBulkTargetError] = useState<string | null>(null);

  // History & Statistics period filters & calendar modes (default to 'today' PnL)
  const [historyFilterMode, setHistoryFilterMode] = useState<'preset' | 'calendar'>('preset');
  const [historyTimeframe, setHistoryTimeframe] = useState<PaperStatsTimeframe>('today');
  const [historyCalendarType, setHistoryCalendarType] = useState<'date' | 'month' | 'year'>('date');
  const [historyDateStr, setHistoryDateStr] = useState<string>(() => getWitaDateString(Date.now()));
  const [historyMonthStr, setHistoryMonthStr] = useState<string>(() => getWitaMonthString(Date.now()));
  const [historyYearStr, setHistoryYearStr] = useState<string>(() => getWitaYearString(Date.now()));

  const [statsFilterMode, setStatsFilterMode] = useState<'preset' | 'calendar'>('preset');
  const [statsTimeframe, setStatsTimeframe] = useState<PaperStatsTimeframe>('today');
  const [statsCalendarType, setStatsCalendarType] = useState<'date' | 'month' | 'year'>('date');
  const [statsDateStr, setStatsDateStr] = useState<string>(() => getWitaDateString(Date.now()));
  const [statsMonthStr, setStatsMonthStr] = useState<string>(() => getWitaMonthString(Date.now()));
  const [statsYearStr, setStatsYearStr] = useState<string>(() => getWitaYearString(Date.now()));
  const [statsCalendarGridMonth, setStatsCalendarGridMonth] = useState<string>(() => getWitaMonthString(Date.now()));
  const [statsWeekNumber, setStatsWeekNumber] = useState<1 | 2 | 3 | 4 | null>(null);

  const [periodClockMs, setPeriodClockMs] = useState<number>(() => getSyncedBinanceNowMs());
  const [historySearch, setHistorySearch] = useState<string>('');
  const [historySideFilter, setHistorySideFilter] = useState<'ALL' | PaperOrderSide>('ALL');
  const [visibleOpenLimit, setVisibleOpenLimit] = useState(50);
  const [visibleHistoryLimit, setVisibleHistoryLimit] = useState(60);

  useEffect(() => {
    if (!isOpen) return;
    setPeriodClockMs(getSyncedBinanceNowMs());
    const timer = setInterval(() => {
      setPeriodClockMs(getSyncedBinanceNowMs());
    }, 30_000);
    return () => clearInterval(timer);
  }, [isOpen, orders.length]);

  useEffect(() => {
    if (cashierMode !== 'manual') {
      setBalanceDraft(String(Number(balance.toFixed(2))));
    }
  }, [balance, cashierMode]);

  useEffect(() => {
    const nextLev = market === 'spot' ? 1 : leverage === 1 ? 10 : leverage;
    setLeverage(nextLev);
    setLeverageDraft(String(nextLev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [market]);

  useEffect(() => {
    setTpDraft('');
    setSlDraft('');
    setPositionCountDraft('1');
    setOrderError(null);
    setOrderSuccessMsg(null);
    setEditingOrderId(null);
    setEditTargetError(null);
  }, [symbol, market]);

  useEffect(() => {
    if (!isOpen) {
      setCashierMode(null);
      setBalanceError(null);
      setBalanceNotice(null);
      setEditingOrderId(null);
      setIsBulkEditOpen(false);
      setBulkTargetError(null);
      setOrderError(null);
      setOrderSuccessMsg(null);
      setHistoryTimeframe('today');
      setStatsTimeframe('today');
      setVisibleOpenLimit(50);
      setVisibleHistoryLimit(60);
    }
  }, [isOpen]);

  const openOrders = useMemo(
    () => orders.filter((o) => o.status === 'open').sort((a, b) => b.openedAtMs - a.openedAtMs),
    [orders]
  );

  const openCountByAssetKey = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of openOrders) {
      const k = getPaperAssetKey(o.symbol, o.market, o.sourceId);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return counts;
  }, [openOrders]);

  const bulkTargetGroups = useMemo(() => {
    const map = new Map<
      string,
      { key: string; symbol: string; market: MarketType; sourceId?: string; orders: PaperOrder[] }
    >();
    for (const o of openOrders) {
      const key = getPaperAssetKey(o.symbol, o.market, o.sourceId);
      const existing = map.get(key);
      if (existing) {
        existing.orders.push(o);
      } else {
        map.set(key, { key, symbol: o.symbol, market: o.market, sourceId: o.sourceId, orders: [o] });
      }
    }
    return Array.from(map.values()).filter((g) => g.orders.length >= 2);
  }, [openOrders]);

  const aggregatedMultiGroups = useMemo(() => {
    const markMap: Record<string, number> = { ...livePrices };
    if (Number.isFinite(currentPrice) && currentPrice > 0) {
      markMap[getPaperAssetKey(symbol, market, sourceId)] = currentPrice;
    }
    return aggregateOpenOrders(openOrders, markMap).filter((g) => g.orderCount >= 2);
  }, [openOrders, livePrices, symbol, market, sourceId, currentPrice]);

  useEffect(() => {
    if (!isBulkEditOpen) return;
    if (bulkTargetGroups.length === 0) {
      setIsBulkEditOpen(false);
      setBulkTargetError(null);
      return;
    }
    if (!bulkTargetGroups.some((g) => g.key === bulkAssetKey)) {
      setBulkAssetKey(bulkTargetGroups[0].key);
      setBulkSideFilter('ALL');
    }
  }, [isBulkEditOpen, bulkTargetGroups, bulkAssetKey]);

  const closedOrders = useMemo(
    () =>
      orders
        .filter((o) => o.status === 'closed')
        .sort((a, b) => (b.closedAtMs ?? b.openedAtMs) - (a.closedAtMs ?? a.openedAtMs)),
    [orders]
  );

  const lockedMargin = useMemo(
    () => openOrders.reduce((sum, o) => sum + o.marginUsd, 0),
    [openOrders]
  );

  const availableBalance = Math.max(0, balance - lockedMargin);

  const crossMarginMarkPrices = useMemo(() => {
    const activeKey = getPaperAssetKey(symbol, market, sourceId);
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) return livePrices;
    return { ...livePrices, [activeKey]: currentPrice };
  }, [livePrices, symbol, market, sourceId, currentPrice]);

  const liquidationByAssetKey = useMemo(() => {
    const levels = new Map<string, number | null>();
    for (const order of openOrders) {
      const assetKey = getPaperAssetKey(order.symbol, order.market, order.sourceId);
      if (levels.has(assetKey)) continue;
      levels.set(
        assetKey,
        computeCrossMarginLiquidationPrice(order, openOrders, balance, crossMarginMarkPrices),
      );
    }
    return levels;
  }, [openOrders, balance, crossMarginMarkPrices]);

  const totalUnrealizedPnl = useMemo(() => {
    const activeKey = getPaperAssetKey(symbol, market, sourceId);
    return openOrders.reduce((sum, o) => {
      const key = getPaperAssetKey(o.symbol, o.market, o.sourceId);
      const isCurrentAsset = key === activeKey && currentPrice > 0;
      const mark = isCurrentAsset ? currentPrice : livePrices[key] ?? o.entryPrice;
      return sum + computeUnrealizedPnl(o, mark).pnlUsd;
    }, 0);
  }, [openOrders, livePrices, symbol, market, sourceId, currentPrice]);

  const totalEquity = balance + totalUnrealizedPnl;
  const unrealizedRoePct = lockedMargin > 0 ? (totalUnrealizedPnl / lockedMargin) * 100 : 0;

  const statsCalendarValidation = useMemo(() => {
    if (statsFilterMode !== 'calendar') return null;
    const value =
      statsCalendarType === 'date'
        ? statsDateStr
        : statsCalendarType === 'month'
          ? statsMonthStr
          : statsYearStr;
    return validateWitaCalendarInput({ mode: statsCalendarType, value });
  }, [statsFilterMode, statsCalendarType, statsDateStr, statsMonthStr, statsYearStr]);

  const statsCalendarErr =
    statsCalendarValidation && !statsCalendarValidation.ok
      ? statsCalendarValidation.error
      : null;

  const statsFilteredClosedOrders = useMemo(() => {
    if (statsFilterMode === 'preset') {
      return filterClosedOrdersByTimeframe(closedOrders, statsTimeframe, periodClockMs);
    }
    if (statsCalendarValidation && !statsCalendarValidation.ok) {
      return [];
    }
    if (statsCalendarType === 'date') {
      return filterClosedOrdersByDate(closedOrders, statsDateStr);
    }
    if (statsCalendarType === 'month') {
      if (statsWeekNumber !== null) {
        return filterClosedOrdersByMonthWeek(closedOrders, statsMonthStr, statsWeekNumber, periodClockMs);
      }
      return filterClosedOrdersByMonth(closedOrders, statsMonthStr);
    }
    return filterClosedOrdersByYear(closedOrders, statsYearStr);
  }, [closedOrders, statsFilterMode, statsTimeframe, statsCalendarType, statsDateStr, statsMonthStr, statsYearStr, statsWeekNumber, periodClockMs, statsCalendarValidation]);

  const stats = useMemo(
    () => computePaperTradingStats(statsFilteredClosedOrders, initialBalance),
    [statsFilteredClosedOrders, initialBalance]
  );

  const statsDayCounts = useMemo(
    () => computeDailyProfitLossCounts(statsFilteredClosedOrders),
    [statsFilteredClosedOrders]
  );

  const periodWinLossCards = useMemo(() => {
    const monthNameLabel = formatMonthLabelId(statsCalendarGridMonth);
    const definitions = [
      { id: 'w1', title: 'Minggu 1', sub: `Tgl 1–7 · ${monthNameLabel}` },
      { id: 'w2', title: 'Minggu 2', sub: `Tgl 8–14 · ${monthNameLabel}` },
      { id: 'w3', title: 'Minggu 3', sub: `Tgl 15–21 · ${monthNameLabel}` },
      { id: 'w4', title: 'Minggu 4', sub: `Tgl 22–30+ (>30) · ${monthNameLabel}` },
      { id: 'month', title: `Total Bulan ${monthNameLabel}`, sub: 'Semua Tanggal' },
    ];
    return definitions.map(({ id, title, sub }) => {
      let subset: PaperOrder[] = [];
      if (id === 'w1') {
        subset = filterClosedOrdersByMonthWeek(closedOrders, statsCalendarGridMonth, 1, periodClockMs);
      } else if (id === 'w2') {
        subset = filterClosedOrdersByMonthWeek(closedOrders, statsCalendarGridMonth, 2, periodClockMs);
      } else if (id === 'w3') {
        subset = filterClosedOrdersByMonthWeek(closedOrders, statsCalendarGridMonth, 3, periodClockMs);
      } else if (id === 'w4') {
        subset = filterClosedOrdersByMonthWeek(closedOrders, statsCalendarGridMonth, 4, periodClockMs);
      } else {
        subset = filterClosedOrdersByMonth(closedOrders, statsCalendarGridMonth);
      }
      const st = computePaperTradingStats(subset, initialBalance);
      const dayCounts = computeDailyProfitLossCounts(subset);
      return {
        timeframe: id,
        displayTitle: title,
        displaySub: sub,
        winCount: st.winCount,
        lossCount: st.lossCount,
        profitDays: dayCounts.profitDays,
        lossDays: dayCounts.lossDays,
        activeDays: dayCounts.activeDays,
        totalTrades: st.totalTrades,
        winRatePct: st.winRatePct,
        totalPnlUsd: st.totalRealizedPnl,
      };
    });
  }, [closedOrders, statsCalendarGridMonth, periodClockMs, initialBalance]);

  const currentWitaMonthStr = useMemo(
    () => getWitaMonthString(periodClockMs),
    [periodClockMs]
  );

  const calendarMonthData = useMemo(
    () => buildDailyPnlCalendarMonth(closedOrders, statsCalendarGridMonth, periodClockMs),
    [closedOrders, statsCalendarGridMonth, periodClockMs]
  );

  const statsPeriodLabel = useMemo(() => {
    if (statsFilterMode === 'preset') {
      return PAPER_STATS_TIMEFRAMES.find((t) => t.timeframe === statsTimeframe)?.label ?? 'Hari Ini';
    }
    if (statsCalendarType === 'date') return formatDateLabelId(statsDateStr);
    if (statsCalendarType === 'month') {
      const monthLabel = formatMonthLabelId(statsMonthStr);
      if (statsWeekNumber === 1) return `Minggu 1 (Tgl 1–7) · ${monthLabel}`;
      if (statsWeekNumber === 2) return `Minggu 2 (Tgl 8–14) · ${monthLabel}`;
      if (statsWeekNumber === 3) return `Minggu 3 (Tgl 15–21) · ${monthLabel}`;
      if (statsWeekNumber === 4) return `Minggu 4 (Tgl 22+ Incl. >30) · ${monthLabel}`;
      return monthLabel;
    }
    return `Tahun ${statsYearStr}`;
  }, [statsFilterMode, statsTimeframe, statsCalendarType, statsDateStr, statsMonthStr, statsYearStr, statsWeekNumber]);

  const historyCalendarValidation = useMemo(() => {
    if (historyFilterMode !== 'calendar') return null;
    const value =
      historyCalendarType === 'date'
        ? historyDateStr
        : historyCalendarType === 'month'
          ? historyMonthStr
          : historyYearStr;
    return validateWitaCalendarInput({ mode: historyCalendarType, value });
  }, [historyFilterMode, historyCalendarType, historyDateStr, historyMonthStr, historyYearStr]);

  const historyCalendarErr =
    historyCalendarValidation && !historyCalendarValidation.ok
      ? historyCalendarValidation.error
      : null;

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toUpperCase();
    let baseOrders = closedOrders;
    if (historyFilterMode === 'preset') {
      baseOrders = filterClosedOrdersByTimeframe(closedOrders, historyTimeframe, periodClockMs);
    } else if (historyCalendarValidation && !historyCalendarValidation.ok) {
      baseOrders = [];
    } else if (historyCalendarType === 'date') {
      baseOrders = filterClosedOrdersByDate(closedOrders, historyDateStr);
    } else if (historyCalendarType === 'month') {
      baseOrders = filterClosedOrdersByMonth(closedOrders, historyMonthStr);
    } else {
      baseOrders = filterClosedOrdersByYear(closedOrders, historyYearStr);
    }

    return baseOrders.filter((o) => {
      if (historySideFilter !== 'ALL' && o.side !== historySideFilter) return false;
      if (q && !o.symbol.includes(q)) return false;
      return true;
    });
  }, [closedOrders, historyFilterMode, historyTimeframe, historyCalendarType, historyDateStr, historyMonthStr, historyYearStr, periodClockMs, historySearch, historySideFilter, historyCalendarValidation]);

  const historyPeriodLabel = useMemo(() => {
    if (historyFilterMode === 'calendar') {
      if (historyCalendarType === 'date') return formatDateLabelId(historyDateStr);
      if (historyCalendarType === 'month') return formatMonthLabelId(historyMonthStr);
      return `Tahun ${historyYearStr}`;
    }
    return PAPER_STATS_TIMEFRAMES.find((t) => t.timeframe === historyTimeframe)?.label ?? 'Hari Ini';
  }, [historyFilterMode, historyCalendarType, historyDateStr, historyMonthStr, historyYearStr, historyTimeframe]);

  // PnL summary for the selected history range (preset timeframe or calendar).
  const filteredHistorySummary = useMemo(
    () => computePaperTradingStats(filteredHistory),
    [filteredHistory]
  );

  if (!isOpen) return null;

  const activeMarkPrice =
    Number.isFinite(currentPrice) && currentPrice > 0
      ? currentPrice
      : livePrices[getPaperAssetKey(symbol, market, sourceId)] ?? 0;
  const parsedLot = parseFloat(lotDraft.replace(',', '.'));
  const validLot = Number.isFinite(parsedLot) && parsedLot > 0 ? parsedLot : 1;
  const rawPositionCountNum = Number(positionCountDraft.trim());
  const isValidIntegerCount =
    positionCountDraft.trim() !== '' &&
    Number.isFinite(rawPositionCountNum) &&
    Number.isInteger(rawPositionCountNum) &&
    rawPositionCountNum >= 1;
  const parsedPositionCount = isValidIntegerCount ? rawPositionCountNum : NaN;
  const cleanPositionCount = isValidIntegerCount
    ? Math.min(MAX_MULTI_POSITIONS_PER_SUBMIT, rawPositionCountNum)
    : 1;
  const cleanLeverage = Math.max(1, Math.min(100, Math.round(leverage || 1)));
  const notionalPerPosUsd = validLot * activeMarkPrice;
  const marginPerPosUsd =
    cleanLeverage > 0 ? notionalPerPosUsd / cleanLeverage : notionalPerPosUsd;
  const maxPositionsByMargin = computeMaxPositionsByMargin(availableBalance, marginPerPosUsd);
  const clickableMaxPositions = Math.min(
    MAX_MULTI_POSITIONS_PER_SUBMIT,
    maxPositionsByMargin
  );
  const totalLots = validLot * cleanPositionCount;
  const notionalUsd = notionalPerPosUsd * cleanPositionCount;
  const estMargin = marginPerPosUsd * cleanPositionCount;
  const estQty = totalLots; // 1 lot = 1 unit of asset, equal to asset price at that time
  const draftOrder =
    activeMarkPrice > 0
      ? createPaperOrder({
          symbol,
          market,
          side,
          lots: totalLots,
          leverage: cleanLeverage,
          entryPrice: activeMarkPrice,
          sourceId,
          finNative,
          orderId: '__cross_margin_preview__',
        })
      : null;
  const activeAssetKey = getPaperAssetKey(symbol, market, sourceId);
  const estLiq = draftOrder
    ? computeCrossMarginLiquidationPrice(
        draftOrder,
        [...openOrders, draftOrder],
        balance,
        { ...crossMarginMarkPrices, [activeAssetKey]: activeMarkPrice },
      )
    : null;

  const parsedTp = parseFloat(tpDraft.replace(',', '.'));
  const parsedSl = parseFloat(slDraft.replace(',', '.'));
  const estTpPnl =
    Number.isFinite(parsedTp) && parsedTp > 0 && estQty > 0 && activeMarkPrice > 0
      ? computeOrderPnl(side, activeMarkPrice, parsedTp, estQty, estMargin)
      : null;
  const estSlPnl =
    Number.isFinite(parsedSl) && parsedSl > 0 && estQty > 0 && activeMarkPrice > 0
      ? computeOrderPnl(side, activeMarkPrice, parsedSl, estQty, estMargin)
      : null;

  const openCashier = (mode: 'deposit' | 'withdraw' | 'manual') => {
    setBalanceError(null);
    setBalanceNotice(null);
    if (mode === 'deposit') {
      setTxAmountDraft('1000');
    } else if (mode === 'withdraw') {
      const suggested = availableBalance >= 100 ? 100 : Math.floor(availableBalance * 100) / 100;
      setTxAmountDraft(suggested > 0 ? String(suggested) : '');
    } else {
      setBalanceDraft(String(Number(balance.toFixed(2))));
    }
    setCashierMode((prev) => (prev === mode ? null : mode));
  };

  const handleConfirmCashierTransaction = (txType: 'deposit' | 'withdraw') => {
    const rawDraft = txAmountDraft.trim().replace(',', '.');
    const parsed = rawDraft === '' ? NaN : Number(rawDraft);
    const txRes = validateBalanceTransaction({
      type: txType,
      amount: parsed,
      currentBalance: balance,
      currentInitialBalance: initialBalance,
      lockedMargin,
    });
    if (!txRes.ok) {
      setBalanceError(txRes.error);
      return;
    }

    const { amount, nextBalance, nextInitialBalance } = txRes.value;
    setBalanceError(null);
    onUpdateBalance(
      nextBalance,
      false,
      nextInitialBalance,
      txType === 'deposit' ? 'DEPOSIT_BALANCE' : 'WITHDRAW_BALANCE',
      `${txType === 'deposit' ? 'Tambah Saldo Simulasi' : 'Pengurangan'} ${formatUsd(amount)} -> Saldo ${formatUsd(nextBalance)}`
    );
    setCashierMode(null);
    setBalanceNotice(
      txType === 'deposit'
        ? `Tambah Saldo Simulasi ${formatUsd(amount)} berhasil masuk ke saldo dompet.`
        : `Pengurangan ${formatUsd(amount)} berhasil diproses dari saldo dompet.`
    );
    setTimeout(() => {
      setBalanceNotice(null);
    }, 3500);
  };

  const handleSaveBalance = (resetBaseline = false) => {
    const rawDraft = balanceDraft.trim().replace(',', '.');
    const parsed = rawDraft === '' ? NaN : Number(rawDraft);
    const balRes = validatePaperBalanceUpdate({
      balance: parsed,
      lockedMargin,
      resetInitial: resetBaseline,
    });
    if (!balRes.ok) {
      setBalanceError(balRes.error);
      return;
    }
    setBalanceError(null);
    const nextBal = Number(balRes.value.balance.toFixed(2));
    onUpdateBalance(
      nextBal,
      resetBaseline,
      resetBaseline ? nextBal : undefined,
      resetBaseline ? 'RESET_BALANCE' : 'UPDATE_BALANCE',
      `Saldo diatur ke ${formatUsd(nextBal)}`
    );
    setCashierMode(null);
    setBalanceNotice(`Saldo dompet diperbarui ke ${formatUsd(nextBal)}.`);
    setTimeout(() => {
      setBalanceNotice(null);
    }, 3500);
  };

  const handleSubmitOrder = (e: React.FormEvent) => {
    e.preventDefault();
    setOrderError(null);
    setOrderSuccessMsg(null);

    if (!Number.isFinite(activeMarkPrice) || activeMarkPrice <= 0) {
      setOrderError('Harga belum tersedia. Tunggu koneksi market aktif.');
      return;
    }

    const rawLotNum = lotDraft.trim() === '' ? NaN : Number(lotDraft.trim().replace(',', '.'));
    const rawCountVal =
      positionCountDraft.trim() === '' ? NaN : Number(positionCountDraft.trim());
    const rawLevVal =
      leverageDraft.trim() === '' ? NaN : Number(leverageDraft.trim());
    const rawTpStr = tpDraft.trim().replace(',', '.');
    const rawSlStr = slDraft.trim().replace(',', '.');
    const rawTpVal = rawTpStr === '' ? '' : Number(rawTpStr);
    const rawSlVal = rawSlStr === '' ? '' : Number(rawSlStr);

    const orderRes = validateOpenPaperOrderInput({
      symbol,
      market,
      side,
      lots: rawLotNum,
      positionCount: rawCountVal,
      leverage: rawLevVal,
      entryPrice: activeMarkPrice,
      takeProfit: rawTpVal,
      stopLoss: rawSlVal,
      availableBalance,
    });
    if (!orderRes.ok) {
      setOrderError(orderRes.error);
      return;
    }

    const validOrder = orderRes.value;
    onOpenOrder({
      symbol: validOrder.symbol,
      market: validOrder.market,
      side: validOrder.side,
      lots: validOrder.lots,
      count: validOrder.positionCount,
      leverage: validOrder.leverage,
      entryPrice: validOrder.entryPrice,
      takeProfit: validOrder.takeProfit,
      stopLoss: validOrder.stopLoss,
      sourceId: sourceId && sourceId !== 'binance' ? sourceId : undefined,
      finNative: sourceId && sourceId !== 'binance' ? finNative : undefined,
    });
    setTpDraft('');
    setSlDraft('');
    setPositionCountDraft('1');
    setActiveTab('running');
    setOrderSuccessMsg(
      validOrder.positionCount > 1
        ? `${validOrder.positionCount} posisi ${validOrder.side} ${validOrder.symbol} (${formatQty(validOrder.lots)} Lot/pos) dibuka pada ${formatPrice(validOrder.entryPrice, pricePrecision)}.`
        : `Order ${validOrder.side} ${validOrder.symbol} dibuka pada ${formatPrice(validOrder.entryPrice, pricePrecision)}.`
    );
    setTimeout(() => {
      setOrderSuccessMsg(null);
    }, 2800);
  };

  const startEditTargets = (order: PaperOrder) => {
    setEditingOrderId(order.orderId);
    setEditTpDraft(order.takeProfit !== null ? String(order.takeProfit) : '');
    setEditSlDraft(order.stopLoss !== null ? String(order.stopLoss) : '');
    setEditTargetError(null);
  };

  const commitEditTargets = (order: PaperOrder, applyToAllSameAsset = false) => {
    let nextTp: number | null = null;
    let nextSl: number | null = null;

    if (editTpDraft.trim() !== '') {
      const val = Number(editTpDraft.trim().replace(',', '.'));
      if (!Number.isFinite(val) || val <= 0) {
        setEditTargetError('TP harus berupa angka > 0.');
        return;
      }
      nextTp = val;
    }

    if (editSlDraft.trim() !== '') {
      const val = Number(editSlDraft.trim().replace(',', '.'));
      if (!Number.isFinite(val) || val <= 0) {
        setEditTargetError('SL harus berupa angka > 0.');
        return;
      }
      nextSl = val;
    }

    const activeKey = getPaperAssetKey(symbol, market, sourceId);
    const assetKey = getPaperAssetKey(order.symbol, order.market, order.sourceId);
    const liveMark =
      assetKey === activeKey && currentPrice > 0
        ? currentPrice
        : livePrices[assetKey] ?? order.entryPrice;
    const refPrice =
      Number.isFinite(liveMark) && liveMark > 0 ? liveMark : order.entryPrice;

    const targetOrders = applyToAllSameAsset
      ? openOrders.filter(
          (o) => getPaperAssetKey(o.symbol, o.market, o.sourceId) === assetKey
        )
      : [order];

    const targetRes = validateTargetsForOrdersDetailed(
      targetOrders,
      refPrice,
      nextTp,
      nextSl
    );
    if (!targetRes.ok) {
      setEditTargetError(targetRes.error);
      return;
    }

    setEditTargetError(null);
    if (applyToAllSameAsset && targetOrders.length >= 2) {
      onUpdateAssetOrderTargets(order.symbol, order.market, nextTp, nextSl, 'ALL', order.sourceId);
      setOrderSuccessMsg(
        `TP/SL diperbarui untuk ${targetOrders.length} order ${order.symbol}.`
      );
      setTimeout(() => {
        setOrderSuccessMsg(null);
      }, 2800);
    } else {
      onUpdateOrderTargets(order.orderId, nextTp, nextSl);
    }
    setEditingOrderId(null);
  };

  const syncBulkDraftsForGroup = (
    groupOrders: PaperOrder[],
    nextSideFilter: 'ALL' | PaperOrderSide
  ) => {
    const scoped =
      nextSideFilter === 'ALL'
        ? groupOrders
        : groupOrders.filter((o) => o.side === nextSideFilter);
    const tps = scoped.map((o) => o.takeProfit);
    const sls = scoped.map((o) => o.stopLoss);
    const firstTp = tps[0] ?? null;
    const firstSl = sls[0] ?? null;
    const allSameTp = firstTp !== null && tps.every((v) => v === firstTp);
    const allSameSl = firstSl !== null && sls.every((v) => v === firstSl);

    setBulkTpDraft(allSameTp ? String(firstTp) : '');
    setBulkSlDraft(allSameSl ? String(firstSl) : '');
    setBulkClearTp(false);
    setBulkClearSl(false);
    setBulkTargetError(null);
  };

  const openBulkEditor = (preferredKey?: string) => {
    if (bulkTargetGroups.length === 0) return;
    const currentKey = getPaperAssetKey(symbol, market, sourceId);
    const chosen =
      (preferredKey && bulkTargetGroups.find((g) => g.key === preferredKey)) ||
      bulkTargetGroups.find((g) => g.key === currentKey) ||
      bulkTargetGroups[0];
    setBulkAssetKey(chosen.key);
    setBulkSideFilter('ALL');
    syncBulkDraftsForGroup(chosen.orders, 'ALL');
    setIsBulkEditOpen(true);
  };

  const selectedBulkGroup =
    bulkTargetGroups.find((g) => g.key === bulkAssetKey) ?? bulkTargetGroups[0] ?? null;

  const bulkTargetOrders = selectedBulkGroup
    ? selectedBulkGroup.orders.filter(
        (o) => bulkSideFilter === 'ALL' || o.side === bulkSideFilter
      )
    : [];

  const commitBulkTargets = () => {
    if (!selectedBulkGroup || bulkTargetOrders.length === 0) return;

    let nextTp: number | null | undefined = undefined;
    if (bulkClearTp) {
      nextTp = null;
    } else if (bulkTpDraft.trim() !== '') {
      const val = Number(bulkTpDraft.trim().replace(',', '.'));
      if (!Number.isFinite(val) || val <= 0) {
        setBulkTargetError('TP harus berupa angka > 0.');
        return;
      }
      nextTp = val;
    }

    let nextSl: number | null | undefined = undefined;
    if (bulkClearSl) {
      nextSl = null;
    } else if (bulkSlDraft.trim() !== '') {
      const val = Number(bulkSlDraft.trim().replace(',', '.'));
      if (!Number.isFinite(val) || val <= 0) {
        setBulkTargetError('SL harus berupa angka > 0.');
        return;
      }
      nextSl = val;
    }

    const liveMark =
      selectedBulkGroup.key === getPaperAssetKey(symbol, market, sourceId) &&
      currentPrice > 0
        ? currentPrice
        : livePrices[selectedBulkGroup.key] ?? bulkTargetOrders[0].entryPrice;
    const refPrice =
      Number.isFinite(liveMark) && liveMark > 0
        ? liveMark
        : bulkTargetOrders[0].entryPrice;

    const targetRes = validateTargetsForOrdersDetailed(
      bulkTargetOrders,
      refPrice,
      nextTp,
      nextSl,
      { requireAtLeastOneTargetParam: true }
    );
    if (!targetRes.ok) {
      setBulkTargetError(targetRes.error);
      return;
    }

    setBulkTargetError(null);
    onUpdateAssetOrderTargets(
      selectedBulkGroup.symbol,
      selectedBulkGroup.market,
      nextTp,
      nextSl,
      bulkSideFilter,
      selectedBulkGroup.sourceId
    );
    setIsBulkEditOpen(false);
    setOrderSuccessMsg(
      `TP/SL diperbarui untuk ${bulkTargetOrders.length} order ${selectedBulkGroup.symbol}.`
    );
    setTimeout(() => {
      setOrderSuccessMsg(null);
    }, 2800);
  };

  const panelBooting = usePanelBoot(460);
  useEscapeToClose(onClose);
  return (
    <div
      className={
        fullScreen
          ? 'pm-fullscreen-page-shell fixed inset-0 z-50 flex items-stretch justify-center bg-black/85 p-0'
          : 'fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-1.5 sm:p-4'
      }
      onMouseDown={fullScreen ? undefined : (e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className={
          fullScreen
            ? 'pm-fullscreen-page-panel animate-modal-in w-full max-w-none bg-[#121215] border-0 rounded-none shadow-2xl overflow-hidden flex flex-col max-h-none'
            : 'animate-modal-in w-full max-w-6xl bg-[#121215] border border-white/[0.12] rounded-2xl shadow-2xl overflow-hidden flex flex-col h-[94%] max-h-[calc(860px/var(--pm-app-scale,1))]'
        }
      >
        {/* Boot animation while the panel content hydrates */}
        <PanelLoadVeil show={panelBooting} label="Memuat ruang kerja" />
        {/* Workspace Header */}
        <div className="pm-trade-workspace-header px-4 sm:px-6 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0 bg-[#121215]">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-base sm:text-lg font-bold text-[#F2F0EB] truncate">
                {workspaceMode === 'history' ? 'History Trade' : 'Trade'}
              </h2>
              {workspaceMode === 'trade' && (
                <span className="pm-workspace-context-pill">
                  {symbol} · {sourceId && sourceId !== 'binance' ? sourceId.toUpperCase() : market === 'futures' ? 'Binance Perp' : 'Binance Spot'}
                </span>
              )}
              {workspaceMode === 'trade' && isReferencePricing && (
                <span className="text-[11px] font-mono text-[#EAB354]">
                  Harga referensi
                </span>
              )}
            </div>
            <p className="text-xs text-stone-400 truncate mt-0.5">
              {workspaceMode === 'history'
                ? 'Riwayat transaksi yang telah ditutup.'
                : workspaceMode === 'trade'
                  ? 'Eksekusi order dan kelola posisi yang sedang terbuka.'
                  : 'Order dan aktivitas akun trading.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup workspace"
            title="Tutup workspace"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-stone-400 hover:text-[#F2F0EB] hover:bg-white/[0.08] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {!workspaceMode && (
          /* Account balance controls are shown only outside the dedicated workspaces. */
          <div className="px-4 sm:px-6 py-3.5 bg-[#0F0F12] border-b border-white/[0.08] shrink-0">
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 flex-1 min-w-0">
                <div className="min-w-0">
                  <div className="text-xs text-stone-400">Saldo Simulasi (USDT)</div>
                  <div className="font-mono text-base sm:text-lg font-bold text-[#F2F0EB] tabular-nums mt-0.5">
                    {formatUsd(balance)}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-xs text-stone-400">Ekuitas Simulasi</div>
                  <div className="font-mono text-base sm:text-lg font-bold text-[#F2F0EB] tabular-nums mt-0.5">
                    {formatUsd(totalEquity)}
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-xs text-stone-400">
                    Tersedia / Terkunci
                  </div>
                  <div className="font-mono text-sm sm:text-base font-semibold text-stone-200 tabular-nums mt-0.5 truncate">
                    {formatUsd(availableBalance)}{' '}
                    <span className="text-stone-500 text-xs">/ {formatUsd(lockedMargin)}</span>
                  </div>
                </div>

                <div className="min-w-0">
                  <div className="text-xs text-stone-400">Unrealized PnL</div>
                  <div
                    className={`font-mono text-base sm:text-lg font-bold tabular-nums mt-0.5 ${
                      totalUnrealizedPnl > 0
                        ? 'text-emerald-400'
                        : totalUnrealizedPnl < 0
                          ? 'text-red-400'
                          : 'text-stone-300'
                    }`}
                  >
                    {formatUsd(totalUnrealizedPnl, true)}{' '}
                    <span className="text-xs font-semibold">
                      ({unrealizedRoePct >= 0 ? '+' : ''}
                      {unrealizedRoePct.toFixed(2)}%)
                    </span>
                  </div>
                </div>
              </div>

              {/* Proportional Large Tambah Saldo Simulasi & Pengurangan Buttons */}
              <div className="grid grid-cols-2 sm:flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openCashier('deposit')}
                  className={`min-h-[46px] px-5 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap transition-colors ${
                    cashierMode === 'deposit'
                      ? 'bg-emerald-400 text-[#0B0B0D] ring-2 ring-emerald-300/40'
                      : 'bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-300 text-[#0B0B0D]'
                  }`}
                >
                  <ArrowDownToLine className="w-4 h-4 shrink-0" />
                  <span>Tambah Saldo Simulasi</span>
                </button>

                <button
                  type="button"
                  onClick={() => openCashier('withdraw')}
                  className={`min-h-[46px] px-5 py-2.5 rounded-xl border text-sm font-bold flex items-center justify-center gap-2 whitespace-nowrap transition-colors ${
                    cashierMode === 'withdraw'
                      ? 'bg-[#EAB354] text-[#0B0B0D] border-[#F5C970]'
                      : 'bg-[#18181C] hover:bg-white/[0.1] active:bg-white/[0.14] border-[#EAB354]/45 text-[#F5C970]'
                  }`}
                >
                  <ArrowUpFromLine className="w-4 h-4 shrink-0" />
                  <span>Pengurangan</span>
                </button>

                <button
                  type="button"
                  onClick={() => openCashier('manual')}
                  title="Atur saldo manual atau reset"
                  className={`col-span-2 sm:col-span-1 min-h-[46px] px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                    cashierMode === 'manual'
                      ? 'bg-white/[0.16] border-white/[0.3] text-[#F2F0EB]'
                      : 'bg-[#0B0B0D] hover:bg-white/[0.08] border-white/[0.1] text-stone-300'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>Atur</span>
                </button>
              </div>
            </div>

            {balanceNotice && (
              <div className="mt-2.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs font-medium text-emerald-300 flex items-center justify-between gap-2">
                <span>{balanceNotice}</span>
                <button
                  type="button"
                  onClick={() => setBalanceNotice(null)}
                  className="text-emerald-200 hover:text-white shrink-0"
                  aria-label="Tutup notifikasi saldo"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Cashier Drawer: Tambah Saldo Simulasi, Pengurangan (Kurangi Saldo Simulasi), or Manual Adjust */}
            {cashierMode && (
              <div className="mt-3 pt-3 border-t border-white/[0.08] space-y-2.5">
                {(cashierMode === 'deposit' || cashierMode === 'withdraw') && (() => {
                  const isDeposit = cashierMode === 'deposit';
                  const parsedTx = Number(txAmountDraft.trim().replace(',', '.'));
                  const txCheck =
                    txAmountDraft.trim() !== ''
                      ? validateBalanceTransaction({
                          type: cashierMode,
                          amount: parsedTx,
                          currentBalance: balance,
                          currentInitialBalance: initialBalance,
                          lockedMargin,
                        })
                      : null;
                  return (
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div>
                          <label className="block text-[11px] font-medium text-stone-400 mb-1">
                            {isDeposit ? 'Nominal Tambah Saldo Simulasi (USDT)' : 'Nominal Pengurangan (USDT)'}
                          </label>
                          <input
                            type="number"
                            min={0}
                            max={isDeposit ? 1000000000 : availableBalance}
                            step="any"
                            value={txAmountDraft}
                            onChange={(e) => {
                              setTxAmountDraft(e.target.value);
                              setBalanceError(null);
                            }}
                            placeholder={isDeposit ? 'Contoh: 1000' : 'Nominal tarik'}
                            className="w-44 sm:w-52 h-11 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.15] focus:border-[#EAB354] text-[#F2F0EB] font-mono text-sm font-semibold tabular-nums focus:outline-none"
                          />
                        </div>

                        <div className="pt-0 sm:pt-4 flex flex-wrap items-center gap-1.5">
                          {isDeposit ? (
                            [100, 500, 1000, 5000, 10000, 50000].map((preset) => (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  setTxAmountDraft(String(preset));
                                  setBalanceError(null);
                                }}
                                className="min-h-[38px] px-3 rounded-lg bg-[#0B0B0D] hover:bg-white/[0.08] border border-white/[0.1] font-mono text-xs font-semibold text-stone-200 transition-colors"
                              >
                                +${preset >= 1000 ? `${preset / 1000}K` : preset}
                              </button>
                            ))
                          ) : (
                            <>
                              {[25, 50, 75, 100].map((pct) => {
                                const pctAmt = Math.floor((availableBalance * (pct / 100)) * 100) / 100;
                                return (
                                  <button
                                    key={pct}
                                    type="button"
                                    disabled={availableBalance < 0.01}
                                    onClick={() => {
                                      setTxAmountDraft(String(pctAmt));
                                      setBalanceError(null);
                                    }}
                                    className="min-h-[38px] px-3 rounded-lg bg-[#0B0B0D] hover:bg-white/[0.08] disabled:opacity-40 border border-white/[0.1] font-mono text-xs font-semibold text-stone-200 transition-colors"
                                  >
                                    {pct === 100 ? '100% Maks' : `${pct}%`}
                                  </button>
                                );
                              })}
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2.5">
                        <div className="text-xs font-mono tabular-nums text-stone-400 mr-1">
                          {isDeposit ? (
                            <span>
                              Saldo nanti:{' '}
                              <span className="text-emerald-400 font-semibold">
                                {txCheck?.ok ? formatUsd(txCheck.value.nextBalance) : formatUsd(balance)}
                              </span>
                            </span>
                          ) : (
                            <span>
                              Maks tarik:{' '}
                              <span className="text-[#F5C970] font-semibold">
                                {formatUsd(availableBalance)}
                              </span>
                              {txCheck?.ok && (
                                <>
                                  {' · '}Sisa:{' '}
                                  <span className="text-[#F2F0EB] font-semibold">
                                    {formatUsd(txCheck.value.nextBalance)}
                                  </span>
                                </>
                              )}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleConfirmCashierTransaction(cashierMode)}
                            className={`min-h-[44px] px-5 py-2 rounded-xl text-sm font-bold flex items-center gap-2 whitespace-nowrap transition-colors ${
                              isDeposit
                                ? 'bg-emerald-500 hover:bg-emerald-400 text-[#0B0B0D]'
                                : 'bg-[#EAB354] hover:bg-[#F5C970] text-[#0B0B0D]'
                            }`}
                          >
                            <Check className="w-4 h-4 shrink-0" />
                            <span>{isDeposit ? 'Konfirmasi Tambah Saldo Simulasi' : 'Konfirmasi Pengurangan'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCashierMode(null);
                              setBalanceError(null);
                            }}
                            className="min-h-[44px] px-3.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-stone-300 hover:text-[#F2F0EB] text-xs font-semibold transition-colors"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {cashierMode === 'manual' && (
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={1000000000}
                        step="any"
                        value={balanceDraft}
                        onChange={(e) => setBalanceDraft(e.target.value)}
                        placeholder="Nominal saldo USDT"
                        className="w-40 sm:w-48 h-11 px-3 rounded-xl bg-[#0B0B0D] border border-[#EAB354]/45 text-[#F2F0EB] font-mono text-sm font-semibold tabular-nums focus:outline-none focus:border-[#F5C970]"
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[1000, 5000, 10000, 50000, 100000].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setBalanceDraft(String(preset))}
                            className="min-h-[38px] px-2.5 rounded-lg bg-[#0B0B0D] hover:bg-white/[0.08] border border-white/[0.1] font-mono text-xs text-stone-300 transition-colors"
                          >
                            ${preset >= 1000 ? `${preset / 1000}K` : preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveBalance(false)}
                        className="min-h-[42px] px-4 rounded-xl bg-[#EAB354] hover:bg-[#F5C970] text-[#0B0B0D] text-xs sm:text-sm font-bold flex items-center gap-1.5 transition-colors"
                      >
                        <Check className="w-4 h-4" />
                        Simpan Saldo
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const resetRes = validatePaperBalanceUpdate({
                            balance: DEFAULT_PAPER_BALANCE,
                            lockedMargin,
                            resetInitial: true,
                          });
                          if (!resetRes.ok) {
                            setBalanceError(resetRes.error);
                            return;
                          }
                          setBalanceError(null);
                          setBalanceDraft(String(DEFAULT_PAPER_BALANCE));
                          onUpdateBalance(
                            DEFAULT_PAPER_BALANCE,
                            true,
                            DEFAULT_PAPER_BALANCE,
                            'RESET_BALANCE',
                            `Saldo direset ke ${formatUsd(DEFAULT_PAPER_BALANCE)}`
                          );
                          setCashierMode(null);
                        }}
                        title="Kembalikan saldo dan modal awal ke $10,000"
                        className="min-h-[42px] px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-stone-200 text-xs font-semibold flex items-center gap-1.5 transition-colors"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset $10K
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCashierMode(null);
                          setBalanceError(null);
                        }}
                        className="min-h-[42px] px-3 rounded-xl text-stone-400 hover:text-[#F2F0EB] text-xs font-semibold transition-colors"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                )}

                {balanceError && (
                  <p className="w-full text-xs text-red-400 font-medium">{balanceError}</p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Main Workspace Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Left: Order Entry Form */}
          <form
            onSubmit={handleSubmitOrder}
            className={`${activeTab === 'history' ? 'hidden' : 'lg:col-span-4'} border-b lg:border-b-0 lg:border-r border-white/[0.08] p-4 sm:p-5 bg-[#0F0F12] flex flex-col gap-3.5 lg:overflow-y-auto`}
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
              <div>
                <div className="text-sm font-bold text-[#F2F0EB]">
                  {symbol} · {market === 'futures' ? 'Futures Perp' : 'Spot'}
                </div>
                <div className="text-xs text-stone-400">Harga pasar referensi</div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-stone-400">Harga Mark</div>
                <div className="font-mono text-sm sm:text-base font-bold text-[#F5C970] tabular-nums">
                  {activeMarkPrice > 0 ? formatPrice(activeMarkPrice, pricePrecision) : '-'}
                </div>
              </div>
            </div>

            {/* Side Selector */}
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0B0B0D] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setSide('LONG')}
                className={`min-h-[42px] rounded-lg text-sm font-bold transition-colors ${
                  side === 'LONG'
                    ? 'bg-emerald-500 text-[#0B0B0D]'
                    : 'text-stone-400 hover:text-[#F2F0EB]'
                }`}
              >
                Buy / Long
              </button>
              <button
                type="button"
                onClick={() => setSide('SHORT')}
                className={`min-h-[42px] rounded-lg text-sm font-bold transition-colors ${
                  side === 'SHORT'
                    ? 'bg-red-500 text-white'
                    : 'text-stone-400 hover:text-[#F2F0EB]'
                }`}
              >
                Sell / Short
              </button>
            </div>

            {/* Lot & Multi-Position Input */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-stone-400 mb-1.5">
                <span>Lot per Posisi (1 Lot = Harga Aset)</span>
                <span className="font-mono tabular-nums text-right">
                  Maks Notional: {formatUsd(availableBalance * cleanLeverage)}
                </span>
              </div>
              <input
                type="number"
                min={0.0001}
                step="any"
                value={lotDraft}
                onChange={(e) => setLotDraft(e.target.value)}
                placeholder="Contoh: 1.0"
                className="w-full h-11 px-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.14] text-[#F2F0EB] font-mono text-sm font-semibold tabular-nums focus:outline-none focus:border-[#EAB354]"
              />
              <div className="grid grid-cols-5 gap-1.5 mt-2">
                {[0.1, 0.5, 1, 5, 10].map((lot) => (
                  <button
                    key={lot}
                    type="button"
                    onClick={() => setLotDraft(String(lot))}
                    className={`min-h-[34px] rounded-lg border font-mono text-xs font-semibold transition-colors ${
                      parsedLot === lot
                        ? 'bg-[#D99B38]/18 border-[#EAB354]/45 text-[#F5C970]'
                        : 'bg-[#0B0B0D] hover:bg-white/[0.08] border-white/[0.08] text-stone-300'
                    }`}
                  >
                    {lot}L
                  </button>
                ))}
              </div>
            </div>

            {/* Position Count Selector */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-xs text-stone-400 mb-1.5">
                <span>Jumlah Posisi Order</span>
                <span className="font-mono text-[#F5C970] tabular-nums text-right">
                  Maks Margin: {maxPositionsByMargin.toLocaleString()}x
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min={1}
                  max={MAX_MULTI_POSITIONS_PER_SUBMIT}
                  step={1}
                  value={positionCountDraft}
                  onChange={(e) => setPositionCountDraft(e.target.value)}
                  placeholder="Contoh: 5, 10, 100"
                  aria-label="Jumlah Posisi"
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.14] text-[#F2F0EB] font-mono text-sm font-semibold tabular-nums focus:outline-none focus:border-[#EAB354]"
                />
                <button
                  type="button"
                  disabled={clickableMaxPositions < 1}
                  onClick={() => {
                    if (clickableMaxPositions >= 1) {
                      setPositionCountDraft(String(clickableMaxPositions));
                    }
                  }}
                  title={
                    maxPositionsByMargin > MAX_MULTI_POSITIONS_PER_SUBMIT
                      ? `Isi batas maksimal per submit (${MAX_MULTI_POSITIONS_PER_SUBMIT.toLocaleString()} posisi)`
                      : `Isi maksimal sesuai margin tersedia (${maxPositionsByMargin.toLocaleString()} posisi)`
                  }
                  className={`h-10 px-3 rounded-xl font-mono text-xs font-bold border transition-colors whitespace-nowrap shrink-0 ${
                    clickableMaxPositions >= 1 && parsedPositionCount === clickableMaxPositions
                      ? 'bg-[#D99B38]/18 border-[#EAB354]/45 text-[#F5C970]'
                      : 'bg-[#0B0B0D] hover:bg-white/[0.08] border-white/[0.12] text-[#F5C970] disabled:opacity-40 disabled:cursor-not-allowed'
                  }`}
                >
                  Maks ({clickableMaxPositions.toLocaleString()}x)
                </button>
              </div>
              <div className="grid grid-cols-5 gap-1.5 mt-2">
                {[1, 5, 10, 50, 100].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setPositionCountDraft(String(cnt))}
                    className={`min-h-[34px] rounded-lg font-mono text-xs font-semibold border transition-colors ${
                      parsedPositionCount === cnt
                        ? 'bg-[#D99B38]/18 border-[#EAB354]/45 text-[#F5C970]'
                        : 'bg-[#0B0B0D] hover:bg-white/[0.08] border-white/[0.08] text-stone-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    {cnt}x
                  </button>
                ))}
              </div>
            </div>

            {/* Leverage */}
            <div>
              <div className="flex items-center justify-between text-xs text-stone-400 mb-1.5">
                <span>Leverage</span>
                <span className="font-mono font-bold text-[#F5C970]">{cleanLeverage}x</span>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {[1, 5, 10, 20, 50].map((lev) => (
                  <button
                    key={lev}
                    type="button"
                    onClick={() => {
                      setLeverage(lev);
                      setLeverageDraft(String(lev));
                    }}
                    className={`min-h-[36px] rounded-lg font-mono text-xs font-semibold border transition-colors ${
                      cleanLeverage === lev
                        ? 'bg-[#D99B38]/18 border-[#EAB354]/45 text-[#F5C970]'
                        : 'bg-[#0B0B0D] hover:bg-white/[0.08] border-white/[0.08] text-stone-300'
                    }`}
                  >
                    {lev}x
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={MAX_PAPER_LEVERAGE}
                  step={1}
                  value={leverageDraft}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setLeverageDraft(raw);
                    const parsed = Number(raw);
                    if (
                      raw.trim() !== '' &&
                      Number.isInteger(parsed) &&
                      parsed >= 1 &&
                      parsed <= MAX_PAPER_LEVERAGE
                    ) {
                      setLeverage(parsed);
                    }
                  }}
                  aria-label="Custom Leverage"
                  className="min-h-[36px] px-1.5 rounded-lg bg-[#0B0B0D] border border-white/[0.12] text-center font-mono text-xs font-semibold text-[#F2F0EB] focus:outline-none focus:border-[#EAB354]"
                />
              </div>
            </div>

            {/* TP & SL Inputs */}
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="flex items-center justify-between text-xs text-stone-400 mb-1">
                  <span>Take Profit</span>
                  {activeMarkPrice > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const factor = side === 'LONG' ? 1.03 : 0.97;
                        setTpDraft((activeMarkPrice * factor).toFixed(pricePrecision));
                      }}
                      className="text-[11px] font-mono text-emerald-400 hover:text-emerald-300"
                    >
                      {side === 'LONG' ? '+3%' : '-3%'}
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={tpDraft}
                  onChange={(e) => setTpDraft(e.target.value)}
                  placeholder="Opsional"
                  className="w-full h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.12] text-[#F2F0EB] font-mono text-xs sm:text-sm tabular-nums focus:outline-none focus:border-emerald-400"
                />
                {estTpPnl && (
                  <div
                    className={`text-[11px] font-mono mt-1 tabular-nums ${
                      estTpPnl.pnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    Est. {cleanPositionCount > 1 ? 'Total ' : ''}PnL:{' '}
                    {formatUsd(estTpPnl.pnlUsd, true)} ({estTpPnl.roePct >= 0 ? '+' : ''}
                    {estTpPnl.roePct.toFixed(1)}%)
                  </div>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-stone-400 mb-1">
                  <span>Stop Loss</span>
                  {activeMarkPrice > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const factor = side === 'LONG' ? 0.98 : 1.02;
                        setSlDraft((activeMarkPrice * factor).toFixed(pricePrecision));
                      }}
                      className="text-[11px] font-mono text-red-400 hover:text-red-300"
                    >
                      {side === 'LONG' ? '-2%' : '+2%'}
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={slDraft}
                  onChange={(e) => setSlDraft(e.target.value)}
                  placeholder="Opsional"
                  className="w-full h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.12] text-[#F2F0EB] font-mono text-xs sm:text-sm tabular-nums focus:outline-none focus:border-red-400"
                />
                {estSlPnl && (
                  <div
                    className={`text-[11px] font-mono mt-1 tabular-nums ${
                      estSlPnl.pnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                    }`}
                  >
                    Est. {cleanPositionCount > 1 ? 'Total ' : ''}PnL:{' '}
                    {formatUsd(estSlPnl.pnlUsd, true)} ({estSlPnl.roePct >= 0 ? '+' : ''}
                    {estSlPnl.roePct.toFixed(1)}%)
                  </div>
                )}
              </div>
            </div>

            {/* Order Metrics Preview */}
            <div className="pt-2.5 border-t border-white/[0.06] space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-stone-400">
                <span>Total Nilai Posisi (Notional)</span>
                <span className="font-mono text-stone-200 tabular-nums">
                  {formatUsd(notionalUsd)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-stone-400">
                <span>
                  {cleanPositionCount > 1
                    ? `Total Margin (${cleanPositionCount}x @ ${formatUsd(marginPerPosUsd)})`
                    : 'Margin Diperlukan'}
                </span>
                <span className="font-mono text-[#F5C970] tabular-nums">
                  {formatUsd(estMargin)}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-stone-400">
                <span>Total Lot / Posisi</span>
                <span className="font-mono text-stone-200 tabular-nums">
                  {formatQty(totalLots)} Lot ({cleanPositionCount} × {formatQty(validLot)}L)
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-stone-400">
                <span>Est. Harga Likuidasi</span>
                <span className="font-mono text-[#F5C970] tabular-nums">
                  {estLiq !== null ? formatPrice(estLiq, pricePrecision) : 'Tidak ada (1x)'}
                </span>
              </div>
            </div>

            {orderError && (
              <div className="px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200">
                {orderError}
              </div>
            )}
            {orderSuccessMsg && (
              <div className="px-3 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-xs text-emerald-200">
                {orderSuccessMsg}
              </div>
            )}

            <button
              type="submit"
              className={`min-h-[46px] w-full rounded-xl font-bold text-sm transition-colors mt-auto ${
                side === 'LONG'
                  ? 'bg-emerald-500 hover:bg-emerald-400 text-[#0B0B0D]'
                  : 'bg-red-500 hover:bg-red-400 text-white'
              }`}
            >
              {cleanPositionCount > 1
                ? `Buka ${cleanPositionCount} Posisi ${side}`
                : `Buka Posisi ${side}`}
            </button>
          </form>

          {/* Right: Running Orders / Order History / Statistics */}
          <div className={`${activeTab === 'history' ? 'lg:col-span-12' : 'lg:col-span-8'} flex flex-col min-h-0 bg-[#0B0B0D]/60`}>
            {/* Order book is a separate market tool, not part of the Trade or History workspace. */}
            {!workspaceMode && (
              <div className="px-3 sm:px-4 pt-3 pb-1 shrink-0 h-[236px] flex min-h-0">
                <OrderBookPanel symbol={symbol} market={market} pricePrecision={pricePrecision} />
              </div>
            )}
            {/* Workspace heading and order actions */}
            <div className="px-4 sm:px-5 pt-3.5 pb-2.5 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0 bg-[#121215]/70">
              {workspaceMode ? (
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#F2F0EB]">
                    {workspaceMode === 'history' ? 'Riwayat transaksi' : 'Order terbuka'}
                  </div>
                  <div className="text-[11px] text-stone-500 mt-0.5">
                    {workspaceMode === 'history' ? 'Detail setiap order yang telah ditutup' : `${openOrders.length} order aktif`}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0B0B0D] border border-white/[0.08] w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setActiveTab('running')}
                    className={`min-h-[40px] px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${activeTab === 'running' ? 'bg-[#D99B38]/18 text-[#F5C970] border border-[#EAB354]/35' : 'text-stone-400 hover:text-[#F2F0EB] border border-transparent'}`}
                  >
                    <ListChecks className="w-4 h-4 shrink-0" />
                    <span>Running ({openOrders.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('history')}
                    className={`min-h-[40px] px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${activeTab === 'history' ? 'bg-[#D99B38]/18 text-[#F5C970] border border-[#EAB354]/35' : 'text-stone-400 hover:text-[#F2F0EB] border border-transparent'}`}
                  >
                    <History className="w-4 h-4 shrink-0" />
                    <span>History ({closedOrders.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('stats')}
                    className={`min-h-[40px] px-3 sm:px-4 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${activeTab === 'stats' ? 'bg-[#D99B38]/18 text-[#F5C970] border border-[#EAB354]/35' : 'text-stone-400 hover:text-[#F2F0EB] border border-transparent'}`}
                  >
                    <BarChart3 className="w-4 h-4 shrink-0" />
                    <span>Statistik</span>
                  </button>
                </div>
              )}

              {activeTab === 'running' && (bulkTargetGroups.length > 0 || openOrders.length >= 2) && (
                <div className="flex flex-wrap items-center gap-2">
                  {bulkTargetGroups.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isBulkEditOpen) {
                          setIsBulkEditOpen(false);
                          setBulkTargetError(null);
                        } else {
                          openBulkEditor();
                        }
                      }}
                      className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                        isBulkEditOpen
                          ? 'bg-[#D99B38]/18 border-[#EAB354]/45 text-[#F5C970]'
                          : 'bg-[#0B0B0D] hover:bg-white/[0.08] border-white/[0.12] text-stone-200'
                      }`}
                    >
                      <Edit3 className="w-3.5 h-3.5 text-[#EAB354]" />
                      <span>Edit TP/SL Massal</span>
                    </button>
                  )}
                  {openOrders.length >= 2 && (
                    <button
                      type="button"
                      onClick={onCloseAllOrders}
                      className="min-h-[38px] px-3.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 text-red-300 text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      Tutup Semua ({openOrders.length})
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Tab Content Area */}
            <div className="flex-1 min-h-0 lg:overflow-y-auto p-4 sm:p-5 flex flex-col gap-2.5">
              {activeTab === 'running' && (
                <div className="space-y-3">
                  {isBulkEditOpen && selectedBulkGroup && (() => {
                    const bulkPrec =
                      selectedBulkGroup.symbol === symbol
                        ? pricePrecision
                        : selectedBulkGroup.orders[0].entryPrice >= 100
                          ? 2
                          : selectedBulkGroup.orders[0].entryPrice >= 1
                            ? 4
                            : 6;
                    const bulkMark =
                      selectedBulkGroup.symbol === symbol &&
                      selectedBulkGroup.market === market &&
                      currentPrice > 0
                        ? currentPrice
                        : livePrices[selectedBulkGroup.key] ??
                          selectedBulkGroup.orders[0].entryPrice;
                    const longCount = selectedBulkGroup.orders.filter(
                      (o) => o.side === 'LONG'
                    ).length;
                    const shortCount = selectedBulkGroup.orders.filter(
                      (o) => o.side === 'SHORT'
                    ).length;
                    const hasMixedSides = longCount > 0 && shortCount > 0;
                    const parsedBulkTp = parseFloat(bulkTpDraft.replace(',', '.'));
                    const parsedBulkSl = parseFloat(bulkSlDraft.replace(',', '.'));
                    const bulkEstTpPnl =
                      !bulkClearTp && bulkTpDraft.trim() !== ''
                        ? computeOrdersProjectedPnl(bulkTargetOrders, parsedBulkTp)
                        : null;
                    const bulkEstSlPnl =
                      !bulkClearSl && bulkSlDraft.trim() !== ''
                        ? computeOrdersProjectedPnl(bulkTargetOrders, parsedBulkSl)
                        : null;

                    return (
                      <div className="p-3.5 sm:p-4 rounded-xl bg-[#121215] border border-[#EAB354]/35 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-xs sm:text-sm font-bold text-[#F5C970]">
                              Ubah TP & SL Massal (Aset Sama)
                            </div>
                            <div className="text-[11px] text-stone-400">
                              Kosongkan kolom jika tidak ingin mengubah target tersebut
                            </div>
                          </div>
                          <div className="text-right font-mono text-xs text-stone-300 tabular-nums">
                            Mark:{' '}
                            <span className="font-bold text-[#F5C970]">
                              {formatPrice(bulkMark, bulkPrec)}
                            </span>
                          </div>
                        </div>

                        {/* Asset Group Selector (when multiple assets have 2+ orders) */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {bulkTargetGroups.map((g) => (
                            <button
                              key={g.key}
                              type="button"
                              onClick={() => {
                                setBulkAssetKey(g.key);
                                setBulkSideFilter('ALL');
                                syncBulkDraftsForGroup(g.orders, 'ALL');
                              }}
                              className={`min-h-[32px] px-2.5 rounded-lg border font-mono text-xs font-semibold transition-colors ${
                                selectedBulkGroup.key === g.key
                                  ? 'bg-[#D99B38]/18 border-[#EAB354]/45 text-[#F5C970]'
                                  : 'bg-[#0B0B0D] hover:bg-white/[0.06] border-white/[0.08] text-stone-300'
                              }`}
                            >
                              {g.symbol} · {g.market === 'futures' ? 'Perp' : 'Spot'} ({g.orders.length})
                            </button>
                          ))}
                        </div>

                        {/* Side Filter when both LONG and SHORT exist on same asset */}
                        {hasMixedSides && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-stone-400 mr-1">Filter Sisi:</span>
                            {(
                              [
                                { id: 'ALL', label: `Semua (${selectedBulkGroup.orders.length})` },
                                { id: 'LONG', label: `LONG (${longCount})` },
                                { id: 'SHORT', label: `SHORT (${shortCount})` },
                              ] as const
                            ).map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setBulkSideFilter(item.id);
                                  syncBulkDraftsForGroup(selectedBulkGroup.orders, item.id);
                                }}
                                className={`min-h-[30px] px-2.5 rounded-lg border text-xs font-semibold transition-colors ${
                                  bulkSideFilter === item.id
                                    ? 'bg-white/[0.12] border-white/[0.25] text-[#F2F0EB]'
                                    : 'bg-[#0B0B0D] border-white/[0.08] text-stone-400 hover:text-stone-200'
                                }`}
                              >
                                {item.label}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <div className="flex items-center justify-between text-xs text-stone-400 mb-1">
                              <span>Take Profit (TP)</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setBulkClearTp((prev) => !prev);
                                  if (!bulkClearTp) setBulkTpDraft('');
                                  setBulkTargetError(null);
                                }}
                                className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                                  bulkClearTp
                                    ? 'bg-red-500/20 border-red-500/45 text-red-300'
                                    : 'bg-[#0B0B0D] border-white/[0.1] text-stone-400 hover:text-stone-200'
                                }`}
                              >
                                {bulkClearTp ? 'Hapus TP ✓' : 'Hapus TP'}
                              </button>
                            </div>
                            <input
                              type="number"
                              step="any"
                              disabled={bulkClearTp}
                              value={bulkClearTp ? '' : bulkTpDraft}
                              onChange={(e) => {
                                setBulkTpDraft(e.target.value);
                                setBulkTargetError(null);
                              }}
                              placeholder={
                                bulkClearTp ? 'TP akan dihapus' : 'Kosong = tetap'
                              }
                              className="w-full h-10 px-3 rounded-lg bg-[#0B0B0D] border border-emerald-500/35 text-xs font-mono text-[#F2F0EB] focus:outline-none disabled:opacity-50"
                            />
                            {bulkEstTpPnl && (
                              <div
                                className={`text-[11px] font-mono mt-1 tabular-nums ${
                                  bulkEstTpPnl.pnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                                }`}
                              >
                                Est. Total PnL ({bulkTargetOrders.length} order):{' '}
                                {formatUsd(bulkEstTpPnl.pnlUsd, true)} (
                                {bulkEstTpPnl.roePct >= 0 ? '+' : ''}
                                {bulkEstTpPnl.roePct.toFixed(1)}%)
                              </div>
                            )}
                          </div>

                          <div>
                            <div className="flex items-center justify-between text-xs text-stone-400 mb-1">
                              <span>Stop Loss (SL)</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setBulkClearSl((prev) => !prev);
                                  if (!bulkClearSl) setBulkSlDraft('');
                                  setBulkTargetError(null);
                                }}
                                className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                                  bulkClearSl
                                    ? 'bg-red-500/20 border-red-500/45 text-red-300'
                                    : 'bg-[#0B0B0D] border-white/[0.1] text-stone-400 hover:text-stone-200'
                                }`}
                              >
                                {bulkClearSl ? 'Hapus SL ✓' : 'Hapus SL'}
                              </button>
                            </div>
                            <input
                              type="number"
                              step="any"
                              disabled={bulkClearSl}
                              value={bulkClearSl ? '' : bulkSlDraft}
                              onChange={(e) => {
                                setBulkSlDraft(e.target.value);
                                setBulkTargetError(null);
                              }}
                              placeholder={
                                bulkClearSl ? 'SL akan dihapus' : 'Kosong = tetap'
                              }
                              className="w-full h-10 px-3 rounded-lg bg-[#0B0B0D] border border-red-500/35 text-xs font-mono text-[#F2F0EB] focus:outline-none disabled:opacity-50"
                            />
                            {bulkEstSlPnl && (
                              <div
                                className={`text-[11px] font-mono mt-1 tabular-nums ${
                                  bulkEstSlPnl.pnlUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                                }`}
                              >
                                Est. Total PnL ({bulkTargetOrders.length} order):{' '}
                                {formatUsd(bulkEstSlPnl.pnlUsd, true)} (
                                {bulkEstSlPnl.roePct >= 0 ? '+' : ''}
                                {bulkEstSlPnl.roePct.toFixed(1)}%)
                              </div>
                            )}
                          </div>
                        </div>

                        {bulkTargetError && (
                          <div className="text-xs text-red-400">{bulkTargetError}</div>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={commitBulkTargets}
                            className="min-h-[38px] px-4 rounded-lg bg-[#EAB354] hover:bg-[#F5C970] text-[#0B0B0D] text-xs font-bold transition-colors"
                          >
                            Terapkan ke {bulkTargetOrders.length} Order {selectedBulkGroup.symbol}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsBulkEditOpen(false);
                              setBulkTargetError(null);
                            }}
                            className="min-h-[38px] px-3 rounded-lg text-xs text-stone-400 hover:text-[#F2F0EB]"
                          >
                            Batal
                          </button>
                        </div>
                      </div>
                    );
                  })()}

                  {aggregatedMultiGroups.length > 0 && (
                    <div className="space-y-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                        Ringkasan Posisi Gabungan (Tampilan Chart)
                      </div>
                      <div className="grid grid-cols-1 gap-2">
                        {aggregatedMultiGroups.map((grp) => {
                          const prec =
                            grp.symbol === symbol
                              ? pricePrecision
                              : grp.avgEntryPrice >= 100
                                ? 2
                                : grp.avgEntryPrice >= 1
                                  ? 4
                                  : 6;
                          const isProfit = grp.unrealizedPnlUsd >= 0;
                          return (
                            <div
                              key={grp.groupKey}
                              className="p-3 rounded-xl bg-[#0F0F12] border border-[#EAB354]/25 flex flex-wrap items-center justify-between gap-2.5"
                            >
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span
                                  className={`text-xs font-mono font-bold px-2 py-0.5 rounded-md ${
                                    grp.side === 'LONG'
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'bg-red-500/20 text-red-300'
                                  }`}
                                >
                                  {grp.side} ({grp.orderCount})
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const refOrder = openOrders.find(
                                      (o) =>
                                        getPaperAssetKey(o.symbol, o.market, o.sourceId) ===
                                        getPaperAssetKey(grp.symbol, grp.market, grp.sourceId),
                                    );
                                    onSelectChartAsset(
                                      grp.symbol,
                                      grp.market,
                                      grp.sourceId,
                                      refOrder?.finNative,
                                    );
                                    onClose();
                                  }}
                                  className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-[#F2F0EB] hover:text-[#F5C970] transition-colors"
                                >
                                  <span>{grp.symbol}</span>
                                  <span className="text-xs font-normal text-stone-400">
                                    · {grp.market === 'futures' ? 'Perp' : 'Spot'}
                                  </span>
                                  <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
                                </button>
                                <span className="font-mono text-xs text-stone-300 tabular-nums">
                                  Avg (Tertimbang Lot): {formatPrice(grp.avgEntryPrice, prec)}
                                  {grp.maxEntryPrice > grp.minEntryPrice
                                    ? ` · Rentang ${formatPrice(grp.minEntryPrice, prec)}–${formatPrice(grp.maxEntryPrice, prec)}`
                                    : ''}{' '}
                                  · {formatQty(grp.totalLots)} Lot · Margin {formatUsd(grp.totalMarginUsd)}
                                </span>
                              </div>

                              <div className="flex items-center gap-2.5 ml-auto">
                                <span
                                  className={`font-mono text-xs sm:text-sm font-bold tabular-nums ${
                                    isProfit ? 'text-emerald-400' : 'text-red-400'
                                  }`}
                                >
                                  {formatUsd(grp.unrealizedPnlUsd, true)} ({grp.roePct >= 0 ? '+' : ''}
                                  {grp.roePct.toFixed(2)}%)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    openBulkEditor(getPaperAssetKey(grp.symbol, grp.market, grp.sourceId))
                                  }
                                  className="min-h-[30px] px-2.5 rounded-lg bg-[#121215] hover:bg-white/[0.08] border border-white/[0.12] text-[11px] font-semibold text-[#F5C970] flex items-center gap-1 transition-colors"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  Edit TP/SL
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {openOrders.length === 0 ? (
                    <div className="flex-1 min-h-[300px] flex flex-col items-center justify-center text-center space-y-2 border border-dashed border-white/[0.1] rounded-2xl px-6">
                      <div className="text-sm font-semibold text-stone-200">
                        Belum ada order yang sedang berjalan
                      </div>
                      <p className="text-xs text-stone-500 max-w-md mx-auto">
                        Gunakan formulir di sebelah kiri untuk membuka posisi LONG atau SHORT pada {symbol}.
                      </p>
                    </div>
                  ) : (
                    <>
                      {openOrders.slice(0, visibleOpenLimit).map((order) => {
                        const assetKey = getPaperAssetKey(order.symbol, order.market, order.sourceId);
                        const sameAssetCount = openCountByAssetKey.get(assetKey) ?? 1;
                        const isCurrentAsset =
                          assetKey === getPaperAssetKey(symbol, market, sourceId) && currentPrice > 0;
                        const mark = isCurrentAsset
                          ? currentPrice
                          : livePrices[assetKey] ?? order.entryPrice;
                        const liquidationPrice = liquidationByAssetKey.get(assetKey) ?? null;
                        const { pnlUsd, roePct } = computeUnrealizedPnl(order, mark);
                        const isPositive = pnlUsd >= 0;
                        const isEditingThis = editingOrderId === order.orderId;
                        const prec = order.symbol === symbol ? pricePrecision : order.entryPrice >= 100 ? 2 : order.entryPrice >= 1 ? 4 : 6;
                        const savedTpPnl =
                          order.takeProfit !== null
                            ? computeOrderPnl(
                                order.side,
                                order.entryPrice,
                                order.takeProfit,
                                order.quantity,
                                order.marginUsd
                              )
                            : null;
                        const savedSlPnl =
                          order.stopLoss !== null
                            ? computeOrderPnl(
                                order.side,
                                order.entryPrice,
                                order.stopLoss,
                                order.quantity,
                                order.marginUsd
                              )
                            : null;
                        const sameAssetOrders =
                          isEditingThis && sameAssetCount >= 2
                            ? openOrders.filter(
                                (o) =>
                                  o.symbol.trim().toUpperCase() ===
                                    order.symbol.trim().toUpperCase() &&
                                  o.market === order.market
                              )
                            : [];
                        const parsedEditTp = isEditingThis
                          ? parseFloat(editTpDraft.replace(',', '.'))
                          : NaN;
                        const parsedEditSl = isEditingThis
                          ? parseFloat(editSlDraft.replace(',', '.'))
                          : NaN;
                        const inlineTpPnl =
                          isEditingThis && editTpDraft.trim() !== ''
                            ? computeOrdersProjectedPnl([order], parsedEditTp)
                            : null;
                        const inlineSlPnl =
                          isEditingThis && editSlDraft.trim() !== ''
                            ? computeOrdersProjectedPnl([order], parsedEditSl)
                            : null;
                        const inlineBulkTpPnl =
                          isEditingThis && sameAssetOrders.length >= 2 && editTpDraft.trim() !== ''
                            ? computeOrdersProjectedPnl(sameAssetOrders, parsedEditTp)
                            : null;
                        const inlineBulkSlPnl =
                          isEditingThis && sameAssetOrders.length >= 2 && editSlDraft.trim() !== ''
                            ? computeOrdersProjectedPnl(sameAssetOrders, parsedEditSl)
                            : null;

                        return (
                          <div
                            key={order.orderId}
                            className="p-3.5 sm:p-4 rounded-xl bg-[#121215] border border-white/[0.08] space-y-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`text-xs font-mono font-bold px-2 py-0.5 rounded-md ${
                                    order.side === 'LONG'
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'bg-red-500/20 text-red-300'
                                  }`}
                                >
                                  {order.side} {order.leverage}x
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onSelectChartAsset(
                                      order.symbol,
                                      order.market,
                                      order.sourceId,
                                      order.finNative,
                                    );
                                    onClose();
                                  }}
                                  title="Buka chart aset ini"
                                  className="inline-flex items-center gap-1 text-sm font-bold text-[#F2F0EB] hover:text-[#F5C970] transition-colors"
                                >
                                  <span>{order.symbol}</span>
                                  <span className="text-xs font-normal text-stone-400">
                                    · {order.market === 'futures' ? 'Perp' : 'Spot'}
                                  </span>
                                  <ArrowUpRight className="w-3.5 h-3.5 text-stone-400" />
                                </button>
                              </div>

                              <div className="text-right">
                                <div
                                  className={`font-mono text-sm sm:text-base font-bold tabular-nums ${
                                    isPositive ? 'text-emerald-400' : 'text-red-400'
                                  }`}
                                >
                                  {formatUsd(pnlUsd, true)} ({roePct >= 0 ? '+' : ''}
                                  {roePct.toFixed(2)}%)
                                </div>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs pt-2 border-t border-white/[0.06]">
                              <div>
                                <div className="text-stone-500">Margin / Lot</div>
                                <div className="font-mono text-stone-200 tabular-nums mt-0.5">
                                  {formatUsd(order.marginUsd)} · {formatQty(order.quantity)} Lot
                                </div>
                              </div>
                              <div>
                                <div className="text-stone-500">Harga Entry</div>
                                <div className="font-mono text-stone-200 tabular-nums mt-0.5">
                                  {formatPrice(order.entryPrice, prec)}
                                </div>
                              </div>
                              <div>
                                <div className="text-stone-500">Harga Mark</div>
                                <div className="font-mono text-[#F5C970] tabular-nums mt-0.5">
                                  {formatPrice(mark, prec)}
                                </div>
                              </div>
                              <div>
                                <div className="text-stone-500">TP / SL</div>
                                <div className="font-mono text-stone-200 tabular-nums mt-0.5">
                                  <span className="text-emerald-400">
                                    {order.takeProfit !== null
                                      ? formatPrice(order.takeProfit, prec)
                                      : '-'}
                                  </span>
                                  {' / '}
                                  <span className="text-red-400">
                                    {order.stopLoss !== null
                                      ? formatPrice(order.stopLoss, prec)
                                      : '-'}
                                  </span>
                                </div>
                                {(savedTpPnl || savedSlPnl) && (
                                  <div className="text-[11px] font-mono tabular-nums mt-0.5">
                                    <span
                                      className={
                                        savedTpPnl
                                          ? savedTpPnl.pnlUsd >= 0
                                            ? 'text-emerald-400/90'
                                            : 'text-red-400/90'
                                          : 'text-stone-500'
                                      }
                                    >
                                      {savedTpPnl ? formatUsd(savedTpPnl.pnlUsd, true) : '-'}
                                    </span>
                                    <span className="text-stone-500"> / </span>
                                    <span
                                      className={
                                        savedSlPnl
                                          ? savedSlPnl.pnlUsd >= 0
                                            ? 'text-emerald-400/90'
                                            : 'text-red-400/90'
                                          : 'text-stone-500'
                                      }
                                    >
                                      {savedSlPnl ? formatUsd(savedSlPnl.pnlUsd, true) : '-'}
                                    </span>
                                  </div>
                                )}
                              </div>
                              <div>
                                <div className="text-stone-500">Likuidasi</div>
                                <div className="font-mono text-stone-300 tabular-nums mt-0.5">
                                  {liquidationPrice !== null
                                    ? formatPrice(liquidationPrice, prec)
                                    : '-'}
                                </div>
                              </div>
                            </div>

                            {isEditingThis ? (
                              <div className="pt-2.5 border-t border-white/[0.06] space-y-2.5">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <div>
                                    <label className="block text-[11px] text-stone-400 mb-1">
                                      Take Profit (TP)
                                    </label>
                                    <input
                                      type="number"
                                      step="any"
                                      value={editTpDraft}
                                      onChange={(e) => setEditTpDraft(e.target.value)}
                                      placeholder="Take Profit"
                                      className="w-full h-9 px-2.5 rounded-lg bg-[#0B0B0D] border border-emerald-500/35 text-xs font-mono text-[#F2F0EB] focus:outline-none"
                                    />
                                    {inlineTpPnl && (
                                      <div
                                        className={`text-[11px] font-mono mt-1 tabular-nums ${
                                          inlineTpPnl.pnlUsd >= 0
                                            ? 'text-emerald-400'
                                            : 'text-red-400'
                                        }`}
                                      >
                                        Est. PnL order ini: {formatUsd(inlineTpPnl.pnlUsd, true)} (
                                        {inlineTpPnl.roePct >= 0 ? '+' : ''}
                                        {inlineTpPnl.roePct.toFixed(1)}%)
                                        {inlineBulkTpPnl && (
                                          <span className="text-stone-300">
                                            {' '}
                                            · Total {sameAssetOrders.length} order:{' '}
                                            {formatUsd(inlineBulkTpPnl.pnlUsd, true)}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                  <div>
                                    <label className="block text-[11px] text-stone-400 mb-1">
                                      Stop Loss (SL)
                                    </label>
                                    <input
                                      type="number"
                                      step="any"
                                      value={editSlDraft}
                                      onChange={(e) => setEditSlDraft(e.target.value)}
                                      placeholder="Stop Loss"
                                      className="w-full h-9 px-2.5 rounded-lg bg-[#0B0B0D] border border-red-500/35 text-xs font-mono text-[#F2F0EB] focus:outline-none"
                                    />
                                    {inlineSlPnl && (
                                      <div
                                        className={`text-[11px] font-mono mt-1 tabular-nums ${
                                          inlineSlPnl.pnlUsd >= 0
                                            ? 'text-emerald-400'
                                            : 'text-red-400'
                                        }`}
                                      >
                                        Est. PnL order ini: {formatUsd(inlineSlPnl.pnlUsd, true)} (
                                        {inlineSlPnl.roePct >= 0 ? '+' : ''}
                                        {inlineSlPnl.roePct.toFixed(1)}%)
                                        {inlineBulkSlPnl && (
                                          <span className="text-stone-300">
                                            {' '}
                                            · Total {sameAssetOrders.length} order:{' '}
                                            {formatUsd(inlineBulkSlPnl.pnlUsd, true)}
                                          </span>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => commitEditTargets(order, false)}
                                    className="min-h-[36px] px-3 rounded-lg bg-[#EAB354] hover:bg-[#F5C970] text-[#0B0B0D] text-xs font-bold"
                                  >
                                    Simpan TP/SL
                                  </button>
                                  {sameAssetCount >= 2 && (
                                    <button
                                      type="button"
                                      onClick={() => commitEditTargets(order, true)}
                                      className="min-h-[36px] px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold transition-colors"
                                    >
                                      Terapkan ke {sameAssetCount} Order {order.symbol}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingOrderId(null);
                                      setEditTargetError(null);
                                    }}
                                    className="min-h-[36px] px-2.5 rounded-lg text-xs text-stone-400 hover:text-[#F2F0EB]"
                                  >
                                    Batal
                                  </button>
                                  {editTargetError && (
                                    <div className="text-xs text-red-400">
                                      {editTargetError}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ) : (
                              <div className="pt-2 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                                <span className="text-[11px] font-mono text-stone-500">
                                  Dibuka: {formatWitaDateTime(order.openedAtMs)}
                                </span>
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => startEditTargets(order)}
                                    className="min-h-[36px] px-3 rounded-lg bg-[#0B0B0D] hover:bg-white/[0.08] border border-white/[0.1] text-xs font-semibold text-stone-200 flex items-center gap-1.5 transition-colors"
                                  >
                                    <Edit3 className="w-3.5 h-3.5 text-[#EAB354]" />
                                    Edit TP/SL
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onCloseOrder(order.orderId, mark)}
                                    className="min-h-[36px] px-3.5 rounded-lg bg-[#D99B38]/15 hover:bg-[#D99B38]/25 border border-[#EAB354]/40 text-xs font-bold text-[#F5C970] transition-colors"
                                  >
                                    Tutup Posisi
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {openOrders.length > visibleOpenLimit && (
                        <button
                          type="button"
                          onClick={() => setVisibleOpenLimit((prev) => prev + 50)}
                          className="w-full min-h-[40px] rounded-xl bg-[#121215] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-[#F5C970] transition-colors"
                        >
                          Tampilkan 50 posisi lainnya ({openOrders.length - visibleOpenLimit} tersisa)
                        </button>
                      )}
                    </>
                  )}
                </div>
              )}

              {activeTab === 'history' && (
                <div className="space-y-3.5">
                  {/* Period & Calendar Selector */}
                  <div className="p-3.5 rounded-xl bg-[#121215] border border-white/[0.08] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 p-1 rounded-lg bg-[#0B0B0D] border border-white/[0.1]">
                        <button
                          type="button"
                          onClick={() => setHistoryFilterMode('preset')}
                          className={`min-h-[32px] px-3 rounded-md text-xs font-semibold transition-colors ${
                            historyFilterMode === 'preset'
                              ? 'bg-[#EAB354] text-[#0B0B0D] font-bold'
                              : 'text-stone-400 hover:text-[#F2F0EB]'
                          }`}
                        >
                          Preset Waktu
                        </button>
                        <button
                          type="button"
                          onClick={() => setHistoryFilterMode('calendar')}
                          className={`min-h-[32px] px-3 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                            historyFilterMode === 'calendar'
                              ? 'bg-[#EAB354] text-[#0B0B0D] font-bold'
                              : 'text-stone-400 hover:text-[#F2F0EB]'
                          }`}
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>Kalender (Tanggal/Bulan/Tahun)</span>
                        </button>
                      </div>
                      <span className="text-[11px] text-stone-500">
                        Pilih rentang waktu untuk menyaring transaksi
                      </span>
                    </div>

                    {historyFilterMode === 'preset' ? (
                      <div className="flex flex-wrap gap-1.5">
                        {PAPER_STATS_TIMEFRAMES.map((item) => {
                          const active = historyTimeframe === item.timeframe;
                          return (
                            <button
                              key={item.timeframe}
                              type="button"
                              onClick={() => {
                                setHistoryTimeframe(item.timeframe);
                                setVisibleHistoryLimit(60);
                              }}
                              className={`min-h-[36px] px-3.5 rounded-lg border text-xs font-semibold transition-colors ${
                                active
                                  ? 'bg-[#EAB354] text-[#0B0B0D] border-[#F5C970] font-bold'
                                  : 'bg-[#0B0B0D] hover:bg-white/[0.06] text-stone-300 border-white/[0.1]'
                              }`}
                            >
                              {item.label}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-2.5 pt-1">
                        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0B0D] border border-white/[0.1] w-fit">
                          {(['date', 'month', 'year'] as const).map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setHistoryCalendarType(t)}
                              className={`min-h-[30px] px-3 rounded-md text-xs font-semibold capitalize transition-colors ${
                                historyCalendarType === t
                                  ? 'bg-[#D99B38]/18 text-[#F5C970] border border-[#EAB354]/40'
                                  : 'text-stone-400 hover:text-[#F2F0EB]'
                              }`}
                            >
                              {t === 'date' ? 'Tanggal' : t === 'month' ? 'Bulan' : 'Tahun'}
                            </button>
                          ))}
                        </div>

                        <div>
                          {historyCalendarType === 'date' && (
                            <input
                              type="date"
                              value={historyDateStr}
                              onChange={(e) => setHistoryDateStr(e.target.value)}
                              className="w-full sm:w-64 h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.15] text-xs font-mono text-[#F2F0EB] focus:outline-none focus:border-[#EAB354]"
                            />
                          )}
                          {historyCalendarType === 'month' && (
                            <input
                              type="month"
                              value={historyMonthStr}
                              onChange={(e) => setHistoryMonthStr(e.target.value)}
                              className="w-full sm:w-64 h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.15] text-xs font-mono text-[#F2F0EB] focus:outline-none focus:border-[#EAB354]"
                            />
                          )}
                          {historyCalendarType === 'year' && (
                            <input
                              type="number"
                              min="2017"
                              max="2100"
                              value={historyYearStr}
                              onChange={(e) => setHistoryYearStr(e.target.value)}
                              placeholder="Tahun (e.g. 2026)"
                              className="w-full sm:w-48 h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.15] text-xs font-mono text-[#F2F0EB] focus:outline-none focus:border-[#EAB354]"
                            />
                          )}
                          {historyCalendarErr && (
                            <p className="mt-1.5 text-xs text-red-400">{historyCalendarErr}</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* PnL History Trade – ringkasan PnL untuk rentang preset/kalender terpilih */}
                  <div
                    className="p-3.5 sm:p-4 rounded-xl bg-[#121215] border border-white/[0.08] space-y-3"
                    data-testid="history-pnl-panel"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs sm:text-sm font-bold text-[#F2F0EB] flex items-center gap-1.5">
                        <History className="w-4 h-4 text-[#EAB354]" />
                        <span>PnL History Trade</span>
                      </div>
                      <span className="px-2.5 py-1 rounded-lg bg-[#D99B38]/15 border border-[#EAB354]/30 text-[11px] font-semibold text-[#F5C970] font-mono tabular-nums">
                        {historyPeriodLabel}
                      </span>
                    </div>

                    <div className="p-3 rounded-xl bg-[#0B0B0D] border border-white/[0.06]">
                      <div className="text-[11px] text-stone-500">
                        Total PnL ({historyPeriodLabel})
                      </div>
                      <div
                        className={`font-mono text-2xl sm:text-3xl font-bold tabular-nums mt-1 ${
                          filteredHistorySummary.totalRealizedPnl > 0
                            ? 'text-emerald-400'
                            : filteredHistorySummary.totalRealizedPnl < 0
                              ? 'text-red-400'
                              : 'text-stone-200'
                        }`}
                      >
                        {formatUsd(filteredHistorySummary.totalRealizedPnl, true)}
                      </div>
                      <div className="text-[11px] font-mono text-stone-500 mt-1 tabular-nums">
                        Gross Profit{' '}
                        <span className="text-emerald-400">
                          {formatUsd(filteredHistorySummary.grossProfit, true)}
                        </span>
                        <span className="mx-1.5 text-stone-600">·</span>
                        Gross Loss{' '}
                        <span className="text-red-400">
                          {formatUsd(-filteredHistorySummary.grossLoss, true)}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                      <div className="px-2.5 py-2 rounded-lg bg-[#0B0B0D] border border-white/[0.06]">
                        <div className="text-[10px] text-stone-500">Order</div>
                        <div className="font-mono text-xs sm:text-sm font-bold text-[#F2F0EB] tabular-nums mt-0.5">
                          {filteredHistorySummary.totalTrades}
                        </div>
                        <div className="text-[10px] font-mono text-stone-500 mt-0.5 tabular-nums">
                          <span className="text-emerald-400">{filteredHistorySummary.winCount}W</span>
                          <span className="mx-0.5">/</span>
                          <span className="text-red-400">{filteredHistorySummary.lossCount}L</span>
                        </div>
                      </div>
                      <div className="px-2.5 py-2 rounded-lg bg-[#0B0B0D] border border-white/[0.06]">
                        <div className="text-[10px] text-stone-500">Win Rate</div>
                        <div
                          className={`font-mono text-xs sm:text-sm font-bold tabular-nums mt-0.5 ${
                            filteredHistorySummary.winRatePct >= 50
                              ? 'text-emerald-400'
                              : 'text-[#F5C970]'
                          }`}
                        >
                          {filteredHistorySummary.winRatePct.toFixed(1)}%
                        </div>
                      </div>
                      <div className="px-2.5 py-2 rounded-lg bg-[#0B0B0D] border border-white/[0.06]">
                        <div className="text-[10px] text-stone-500">Profit Factor</div>
                        <div className="font-mono text-xs sm:text-sm font-bold text-[#F2F0EB] tabular-nums mt-0.5">
                          {Number.isFinite(filteredHistorySummary.profitFactor)
                            ? filteredHistorySummary.profitFactor.toFixed(2)
                            : '∞'}
                        </div>
                      </div>
                      <div className="px-2.5 py-2 rounded-lg bg-[#0B0B0D] border border-white/[0.06]">
                        <div className="text-[10px] text-stone-500">Expectancy / Order</div>
                        <div
                          className={`font-mono text-xs sm:text-sm font-bold tabular-nums mt-0.5 ${
                            filteredHistorySummary.expectancyUsd > 0
                              ? 'text-emerald-400'
                              : filteredHistorySummary.expectancyUsd < 0
                                ? 'text-red-400'
                                : 'text-stone-300'
                          }`}
                        >
                          {formatUsd(filteredHistorySummary.expectancyUsd, true)}
                        </div>
                      </div>
                      <div className="px-2.5 py-2 rounded-lg bg-[#0B0B0D] border border-white/[0.06]">
                        <div className="text-[10px] text-stone-500">Trade Terbaik</div>
                        <div className="font-mono text-xs sm:text-sm font-bold text-emerald-400 tabular-nums mt-0.5">
                          {formatUsd(filteredHistorySummary.bestTradePnl, true)}
                        </div>
                      </div>
                      <div className="px-2.5 py-2 rounded-lg bg-[#0B0B0D] border border-white/[0.06]">
                        <div className="text-[10px] text-stone-500">Trade Terburuk</div>
                        <div className="font-mono text-xs sm:text-sm font-bold text-red-400 tabular-nums mt-0.5">
                          {formatUsd(filteredHistorySummary.worstTradePnl, true)}
                        </div>
                      </div>
                    </div>
                  </div>

                  {!historyTimeframe ? (
                    <div className="py-14 px-4 text-center space-y-2 border border-dashed border-white/[0.1] rounded-2xl">
                      <div className="text-sm font-semibold text-stone-200">
                        Pilih periode yang ingin ditampilkan
                      </div>
                      <p className="text-xs text-stone-500 max-w-md mx-auto">
                        Pilih salah satu rentang waktu di atas untuk menyaring daftar history trade pada periode tersebut.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-2 px-3 h-10 rounded-xl bg-[#121215] border border-white/[0.1] flex-1 min-w-[200px] max-w-xs">
                          <Search className="w-4 h-4 text-stone-400 shrink-0" />
                          <input
                            type="text"
                            value={historySearch}
                            onChange={(e) => {
                              setHistorySearch(e.target.value);
                              setVisibleHistoryLimit(60);
                            }}
                            placeholder="Cari pair (BTC, ETH...)"
                            className="w-full bg-transparent text-xs sm:text-sm text-[#F2F0EB] placeholder:text-stone-500 focus:outline-none"
                          />
                        </div>
                        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#121215] border border-white/[0.08]">
                          {(['ALL', 'LONG', 'SHORT'] as const).map((f) => (
                            <button
                              key={f}
                              type="button"
                              onClick={() => {
                                setHistorySideFilter(f);
                                setVisibleHistoryLimit(60);
                              }}
                              className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold transition-colors ${
                                historySideFilter === f
                                  ? 'bg-[#D99B38]/18 text-[#F5C970]'
                                  : 'text-stone-400 hover:text-[#F2F0EB]'
                              }`}
                            >
                              {f === 'ALL' ? 'Semua' : f}
                            </button>
                          ))}
                        </div>
                      </div>

                      {filteredHistory.length === 0 ? (
                        <div className="flex-1 min-h-[300px] flex flex-col items-center justify-center text-center space-y-2 border border-dashed border-white/[0.1] rounded-2xl px-6">
                          <div className="text-sm font-semibold text-stone-200">
                            {closedOrders.length === 0
                              ? 'Belum ada riwayat order tertutup'
                              : 'Tidak ada order pada periode atau filter ini'}
                          </div>
                          <p className="text-xs text-stone-500">
                            Semua order yang ditutup manual, TP, SL, atau likuidasi tersimpan permanen dan tidak dapat dihapus
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {filteredHistory.slice(0, visibleHistoryLimit).map((order) => {
                            const win = order.realizedPnlUsd >= 0;
                            const prec =
                              order.symbol === symbol
                                ? pricePrecision
                                : order.entryPrice >= 100
                                  ? 2
                                  : order.entryPrice >= 1
                                    ? 4
                                    : 6;
                            return (
                              <div
                                key={order.orderId}
                                className="p-3.5 rounded-xl bg-[#121215] border border-white/[0.08] space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`text-xs font-mono font-bold px-2 py-0.5 rounded-md ${
                                        order.side === 'LONG'
                                          ? 'bg-emerald-500/20 text-emerald-300'
                                          : 'bg-red-500/20 text-red-300'
                                      }`}
                                    >
                                      {order.side} {order.leverage}x
                                    </span>
                                    <span className="text-sm font-bold text-[#F2F0EB]">
                                      {order.symbol}
                                    </span>
                                    <span className="text-xs text-stone-400">
                                      · {order.market === 'futures' ? 'Perp' : 'Spot'} ·{' '}
                                      {formatCloseReason(order.closeReason)}
                                    </span>
                                  </div>
                                  <div
                                    className={`font-mono text-sm sm:text-base font-bold tabular-nums ${
                                      win ? 'text-emerald-400' : 'text-red-400'
                                    }`}
                                  >
                                    {formatUsd(order.realizedPnlUsd, true)} ({order.roePct >= 0 ? '+' : ''}
                                    {order.roePct.toFixed(2)}%)
                                  </div>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs pt-2 border-t border-white/[0.06]">
                                  <div>
                                    <div className="text-stone-500">Margin / Lot</div>
                                    <div className="font-mono text-stone-200 tabular-nums">
                                      {formatUsd(order.marginUsd)} · {formatQty(order.quantity)} Lot
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-stone-500">Entry → Exit</div>
                                    <div className="font-mono text-stone-200 tabular-nums">
                                      {formatPrice(order.entryPrice, prec)} →{' '}
                                      {order.exitPrice !== null
                                        ? formatPrice(order.exitPrice, prec)
                                        : '-'}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-stone-500">Durasi</div>
                                    <div className="font-mono text-stone-300">
                                      {formatDuration(order.openedAtMs, order.closedAtMs)}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-stone-500">Waktu Tutup</div>
                                    <div className="font-mono text-stone-300">
                                      {formatWitaDateTime(order.closedAtMs)}
                                    </div>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                          {filteredHistory.length > visibleHistoryLimit && (
                            <button
                              type="button"
                              onClick={() => setVisibleHistoryLimit((prev) => prev + 60)}
                              className="w-full min-h-[40px] rounded-xl bg-[#121215] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-semibold text-[#F5C970] transition-colors"
                            >
                              Tampilkan 60 riwayat lainnya ({filteredHistory.length - visibleHistoryLimit} tersisa)
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {!workspaceMode && activeTab === 'stats' && (
                <div className="space-y-4">
                  {/* Info Win & Loss Mingguan (1-4) dan Total Bulan */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    {periodWinLossCards.map((item) => {
                      const isActive =
                        statsFilterMode === 'calendar' &&
                        statsCalendarType === 'month' &&
                        statsMonthStr === statsCalendarGridMonth &&
                        ((item.timeframe === 'month' && statsWeekNumber === null) ||
                         (item.timeframe === 'w1' && statsWeekNumber === 1) ||
                         (item.timeframe === 'w2' && statsWeekNumber === 2) ||
                         (item.timeframe === 'w3' && statsWeekNumber === 3) ||
                         (item.timeframe === 'w4' && statsWeekNumber === 4));
                      const deciders = item.winCount + item.lossCount;
                      const winSharePct = deciders > 0 ? (item.winCount / deciders) * 100 : 0;
                      const lossSharePct = deciders > 0 ? (item.lossCount / deciders) * 100 : 0;

                      return (
                        <button
                          key={item.timeframe}
                          type="button"
                          onClick={() => {
                            setStatsFilterMode('calendar');
                            setStatsCalendarType('month');
                            setStatsMonthStr(statsCalendarGridMonth);
                            if (item.timeframe === 'w1') setStatsWeekNumber(1);
                            else if (item.timeframe === 'w2') setStatsWeekNumber(2);
                            else if (item.timeframe === 'w3') setStatsWeekNumber(3);
                            else if (item.timeframe === 'w4') setStatsWeekNumber(4);
                            else setStatsWeekNumber(null);
                          }}
                          className={`text-left p-3.5 rounded-xl border transition-all ${
                            item.timeframe === 'month' ? 'col-span-2 sm:col-span-1' : ''
                          } ${
                            isActive
                              ? 'bg-[#18181C] border-[#EAB354]/70 shadow-sm'
                              : 'bg-[#121215] border-white/[0.08] hover:border-white/[0.2] hover:bg-[#18181C]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-stone-200 truncate">
                              {item.displayTitle}
                            </span>
                            <span className="text-[10px] font-mono text-stone-500 uppercase shrink-0">
                              {item.timeframe}
                            </span>
                          </div>
                          <div className="text-[10px] text-stone-400 mt-0.5 truncate">
                            {item.displaySub}
                          </div>

                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <div className="px-2 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                              <div className="text-[10px] font-semibold uppercase text-emerald-400/80">
                                Win
                              </div>
                              <div className="font-mono text-lg font-bold text-emerald-400 tabular-nums leading-tight">
                                {item.winCount}
                              </div>
                            </div>
                            <div className="px-2 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20">
                              <div className="text-[10px] font-semibold uppercase text-red-400/80">
                                Loss
                              </div>
                              <div className="font-mono text-lg font-bold text-red-400 tabular-nums leading-tight">
                                {item.lossCount}
                              </div>
                            </div>
                          </div>

                          <div className="mt-2 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden flex">
                            {deciders > 0 && (
                              <>
                                <div
                                  className="h-full bg-emerald-400 transition-all"
                                  style={{ width: `${winSharePct}%` }}
                                />
                                <div
                                  className="h-full bg-red-400 transition-all"
                                  style={{ width: `${lossSharePct}%` }}
                                />
                              </>
                            )}
                          </div>

                          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                            <span className="text-emerald-400/90">
                              {item.profitDays} Hari Profit
                            </span>
                            <span className="text-red-400/90">
                              {item.lossDays} Hari Loss
                            </span>
                          </div>

                          <div className="mt-1.5 text-[11px] font-mono tabular-nums flex items-center justify-between gap-1">
                            <span
                              className={`font-bold ${
                                item.totalPnlUsd > 0
                                  ? 'text-emerald-400'
                                  : item.totalPnlUsd < 0
                                    ? 'text-red-400'
                                    : 'text-stone-400'
                              }`}
                            >
                              {formatUsd(item.totalPnlUsd, true)}
                            </span>
                            <span className="text-stone-400">
                              {item.totalTrades} Trade
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Two-Column Core: Kolom Kalender PnL (s/d Hari Ini) + Filter & KPI Periode */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                    {/* Kolom Kalender PnL History Trade hingga Hari Ini */}
                    <div className="lg:col-span-7 p-3.5 sm:p-4 rounded-xl bg-[#121215] border border-white/[0.08] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-xs sm:text-sm font-bold text-[#F2F0EB] flex items-center gap-1.5">
                            <Calendar className="w-4 h-4 text-[#EAB354]" />
                            <span>Kalender PnL History Trade (s/d Hari Ini)</span>
                          </div>
                          <div className="text-[11px] text-stone-400 mt-0.5">
                            Statistik &amp; riwayat trade harian
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setStatsCalendarGridMonth((prev) => shiftWitaMonthString(prev, -1))
                            }
                            title="Bulan sebelumnya"
                            className="w-8 h-8 rounded-lg bg-[#0B0B0D] hover:bg-white/[0.08] border border-white/[0.1] flex items-center justify-center text-stone-300"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <div className="min-w-[126px] text-center text-xs font-bold text-[#F2F0EB] font-mono">
                            {formatMonthLabelId(calendarMonthData.monthStr)}
                          </div>
                          <button
                            type="button"
                            disabled={calendarMonthData.monthStr >= currentWitaMonthStr}
                            onClick={() =>
                              setStatsCalendarGridMonth((prev) => shiftWitaMonthString(prev, 1))
                            }
                            title="Bulan berikutnya"
                            className="w-8 h-8 rounded-lg bg-[#0B0B0D] hover:bg-white/[0.08] disabled:opacity-35 disabled:pointer-events-none border border-white/[0.1] flex items-center justify-center text-stone-300"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const todayStr = getWitaDateString(periodClockMs);
                              const todayMonth = getWitaMonthString(periodClockMs);
                              setStatsCalendarGridMonth(todayMonth);
                              setStatsFilterMode('calendar');
                              setStatsCalendarType('date');
                              setStatsDateStr(todayStr);
                            }}
                            className="h-8 px-2.5 rounded-lg bg-[#D99B38]/15 hover:bg-[#D99B38]/25 border border-[#EAB354]/35 text-[11px] font-semibold text-[#F5C970]"
                          >
                            Hari Ini
                          </button>
                        </div>
                      </div>

                      {/* Ringkasan Bulan Kalender (s/d Hari Ini) */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="px-2.5 py-2 rounded-lg bg-[#0B0B0D] border border-white/[0.06]">
                          <div className="text-[10px] text-stone-500">PnL Bulan (s/d Hari Ini)</div>
                          <div
                            className={`font-mono text-xs sm:text-sm font-bold tabular-nums mt-0.5 ${
                              calendarMonthData.monthTotalPnlUsd > 0
                                ? 'text-emerald-400'
                                : calendarMonthData.monthTotalPnlUsd < 0
                                  ? 'text-red-400'
                                  : 'text-stone-300'
                            }`}
                          >
                            {formatUsd(calendarMonthData.monthTotalPnlUsd, true)}
                          </div>
                        </div>
                        <div className="px-2.5 py-2 rounded-lg bg-[#0B0B0D] border border-white/[0.06]">
                          <div className="text-[10px] text-stone-500">WR Bulan Ini</div>
                          <div className="font-mono text-xs sm:text-sm font-bold text-[#F2F0EB] tabular-nums mt-0.5">
                            {calendarMonthData.monthWinRatePct.toFixed(1)}%{' '}
                            <span className="text-[10px] text-stone-400 font-normal">
                              ({calendarMonthData.monthTradeCount}T)
                            </span>
                          </div>
                        </div>
                        <div className="px-2.5 py-2 rounded-lg bg-[#0B0B0D] border border-white/[0.06]">
                          <div className="text-[10px] text-stone-500">Hari Profit / Loss</div>
                          <div className="font-mono text-xs sm:text-sm font-bold tabular-nums mt-0.5">
                            <span className="text-emerald-400">{calendarMonthData.greenDays} Profit</span>
                            <span className="text-stone-600 mx-1">/</span>
                            <span className="text-red-400">{calendarMonthData.redDays} Loss</span>
                          </div>
                        </div>
                      </div>

                      {/* 7-Column Weekday Header */}
                      <div className="grid grid-cols-7 gap-1 text-center">
                        {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((dayLabel) => (
                          <div
                            key={dayLabel}
                            className="py-1 text-[10px] font-semibold uppercase tracking-wide text-stone-500"
                          >
                            {dayLabel}
                          </div>
                        ))}
                      </div>

                      {/* 7-Column Calendar Cells */}
                      <div className="grid grid-cols-7 gap-1">
                        {Array.from({ length: calendarMonthData.leadingEmptyDays }).map((_, i) => (
                          <div
                            key={`empty-${i}`}
                            className="min-h-[56px] sm:min-h-[62px] rounded-lg bg-[#0B0B0D]/35 border border-white/[0.03]"
                          />
                        ))}

                        {calendarMonthData.days.map((cell) => {
                          const isSelected =
                            statsFilterMode === 'calendar' &&
                            statsCalendarType === 'date' &&
                            statsDateStr === cell.dateStr;

                          if (cell.isFuture) {
                            return (
                              <div
                                key={cell.dateStr}
                                className="min-h-[56px] sm:min-h-[62px] p-1 sm:p-1.5 rounded-lg bg-[#0B0B0D]/30 border border-white/[0.04] opacity-35 flex flex-col justify-between select-none"
                              >
                                <span className="font-mono text-[10px] text-stone-500">
                                  {cell.day}
                                </span>
                                <span className="font-mono text-[10px] text-stone-600 text-center">
                                  –
                                </span>
                              </div>
                            );
                          }

                          const hasTrades = cell.tradeCount > 0;
                          const isProfit = hasTrades && cell.totalPnlUsd > 0;
                          const isLoss = hasTrades && cell.totalPnlUsd < 0;

                          return (
                            <button
                              key={cell.dateStr}
                              type="button"
                              onClick={() => {
                                setStatsFilterMode('calendar');
                                setStatsCalendarType('date');
                                setStatsDateStr(cell.dateStr);
                              }}
                              title={`${formatDateLabelId(cell.dateStr)}: ${formatUsd(
                                cell.totalPnlUsd,
                                true
                              )} (${cell.tradeCount} trade, WR ${cell.winRatePct.toFixed(0)}%)`}
                              className={`min-h-[56px] sm:min-h-[62px] p-1 sm:p-1.5 rounded-lg border text-left flex flex-col justify-between transition-all ${
                                isSelected
                                  ? 'ring-2 ring-[#EAB354] border-[#EAB354] bg-[#D99B38]/15'
                                  : isProfit
                                    ? 'bg-emerald-500/12 border-emerald-500/35 hover:bg-emerald-500/20'
                                    : isLoss
                                      ? 'bg-red-500/12 border-red-500/35 hover:bg-red-500/20'
                                      : 'bg-[#0B0B0D] border-white/[0.07] hover:border-white/[0.2]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-0.5 w-full">
                                <span
                                  className={`font-mono text-[10px] font-bold ${
                                    cell.isToday ? 'text-[#F5C970]' : 'text-stone-300'
                                  }`}
                                >
                                  {cell.day}
                                </span>
                                {cell.isToday && (
                                  <span className="w-1.5 h-1.5 rounded-full bg-[#EAB354] shrink-0" />
                                )}
                              </div>

                              {hasTrades ? (
                                <div className="w-full">
                                  <div
                                    className={`font-mono text-[10px] sm:text-[11px] font-bold tabular-nums leading-tight truncate ${
                                      isProfit
                                        ? 'text-emerald-400'
                                        : isLoss
                                          ? 'text-red-400'
                                          : 'text-stone-300'
                                    }`}
                                  >
                                    {formatCompactUsd(cell.totalPnlUsd)}
                                  </div>
                                  <div className="font-mono text-[9px] text-stone-400 tabular-nums leading-tight truncate">
                                    {cell.tradeCount}T·{cell.winRatePct.toFixed(0)}%
                                  </div>
                                </div>
                              ) : (
                                <div className="font-mono text-[10px] text-stone-600 text-center">
                                  –
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {statsFilterMode === 'calendar' && statsCalendarType === 'date' && (
                        <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] text-xs">
                          <span className="text-stone-300">
                            Terpilih: <strong className="text-[#F5C970]">{formatDateLabelId(statsDateStr)}</strong>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setHistoryFilterMode('calendar');
                              setHistoryCalendarType('date');
                              setHistoryDateStr(statsDateStr);
                              setActiveTab('history');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#F5C970] text-[11px] font-semibold transition-colors"
                          >
                            <span>Lihat Order di History</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Kolom Kanan: Filter Periode & 4 KPI Utama */}
                    <div className="lg:col-span-5 space-y-3">
                      <div className="p-3.5 rounded-xl bg-[#121215] border border-white/[0.08] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0B0D] border border-white/[0.1]">
                            <button
                              type="button"
                              onClick={() => setStatsFilterMode('preset')}
                              className={`min-h-[30px] px-2.5 rounded-md text-xs font-semibold transition-colors ${
                                statsFilterMode === 'preset'
                                  ? 'bg-[#EAB354] text-[#0B0B0D] font-bold'
                                  : 'text-stone-400 hover:text-[#F2F0EB]'
                              }`}
                            >
                              Preset
                            </button>
                            <button
                              type="button"
                              onClick={() => setStatsFilterMode('calendar')}
                              className={`min-h-[30px] px-2.5 rounded-md text-xs font-semibold flex items-center gap-1 transition-colors ${
                                statsFilterMode === 'calendar'
                                  ? 'bg-[#EAB354] text-[#0B0B0D] font-bold'
                                  : 'text-stone-400 hover:text-[#F2F0EB]'
                              }`}
                            >
                              <Calendar className="w-3.5 h-3.5" />
                              <span>Kalender</span>
                            </button>
                          </div>
                          <span className="text-[11px] font-mono text-[#F5C970] font-semibold">
                            {statsPeriodLabel}
                          </span>
                        </div>

                        {statsFilterMode === 'preset' ? (
                          <div className="flex flex-wrap gap-1.5">
                            {PAPER_STATS_TIMEFRAMES.map((item) => {
                              const active = statsTimeframe === item.timeframe;
                              return (
                                <button
                                  key={item.timeframe}
                                  type="button"
                                  onClick={() => setStatsTimeframe(item.timeframe)}
                                  className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold transition-colors ${
                                    active
                                      ? 'bg-[#EAB354] text-[#0B0B0D] border-[#F5C970] font-bold'
                                      : 'bg-[#0B0B0D] hover:bg-white/[0.06] text-stone-300 border-white/[0.1]'
                                  }`}
                                >
                                  {item.label}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="space-y-2.5 pt-0.5">
                            <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0B0B0D] border border-white/[0.1] w-fit">
                              {(['date', 'month', 'year'] as const).map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() => setStatsCalendarType(t)}
                                  className={`min-h-[28px] px-2.5 rounded-md text-xs font-semibold capitalize transition-colors ${
                                    statsCalendarType === t
                                      ? 'bg-[#D99B38]/18 text-[#F5C970] border border-[#EAB354]/40'
                                      : 'text-stone-400 hover:text-[#F2F0EB]'
                                  }`}
                                >
                                  {t === 'date' ? 'Tanggal' : t === 'month' ? 'Bulan' : 'Tahun'}
                                </button>
                              ))}
                            </div>
                            <div>
                              {statsCalendarType === 'date' && (
                                <input
                                  type="date"
                                  value={statsDateStr}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setStatsDateStr(v);
                                    if (validateWitaCalendarInput({ mode: 'date', value: v }).ok) {
                                      setStatsCalendarGridMonth(v.slice(0, 7));
                                    }
                                  }}
                                  className="w-full h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.15] text-xs font-mono text-[#F2F0EB] focus:outline-none focus:border-[#EAB354]"
                                />
                              )}
                              {statsCalendarType === 'month' && (
                                <input
                                  type="month"
                                  value={statsMonthStr}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    setStatsMonthStr(v);
                                    if (validateWitaCalendarInput({ mode: 'month', value: v }).ok) {
                                      setStatsCalendarGridMonth(v);
                                    }
                                  }}
                                  className="w-full h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.15] text-xs font-mono text-[#F2F0EB] focus:outline-none focus:border-[#EAB354]"
                                />
                              )}
                              {statsCalendarType === 'year' && (
                                <input
                                  type="number"
                                  min="2017"
                                  max="2100"
                                  value={statsYearStr}
                                  onChange={(e) => setStatsYearStr(e.target.value)}
                                  placeholder="Tahun (e.g. 2026)"
                                  className="w-full h-10 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.15] text-xs font-mono text-[#F2F0EB] focus:outline-none focus:border-[#EAB354]"
                                />
                              )}
                              {statsCalendarErr && (
                                <p className="mt-1.5 text-xs text-red-400">{statsCalendarErr}</p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Primary 4 KPI Grid */}
                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="p-3.5 rounded-xl bg-[#121215] border border-white/[0.08]">
                          <div className="text-xs text-stone-400">Order ({statsPeriodLabel})</div>
                          <div className="font-mono text-xl font-bold text-[#F2F0EB] tabular-nums mt-1">
                            {stats.totalTrades}
                          </div>
                          <div className="text-[11px] font-mono text-stone-500 mt-0.5 tabular-nums">
                            {stats.winCount} Win · {stats.lossCount} Loss
                          </div>
                          <div className="text-[11px] font-mono mt-0.5 tabular-nums">
                            <span className="text-emerald-400">{statsDayCounts.profitDays} Hari Profit</span>
                            <span className="text-stone-600 mx-1">/</span>
                            <span className="text-red-400">{statsDayCounts.lossDays} Hari Loss</span>
                          </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-[#121215] border border-white/[0.08]">
                          <div className="text-xs text-stone-400">Win Rate</div>
                          <div
                            className={`font-mono text-xl font-bold tabular-nums mt-1 ${
                              stats.winRatePct >= 50 ? 'text-emerald-400' : 'text-[#F5C970]'
                            }`}
                          >
                            {stats.winRatePct.toFixed(1)}%
                          </div>
                          <div className="text-[11px] font-mono text-stone-500 mt-0.5">
                            Rasio Profit Simulasi
                          </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-[#121215] border border-white/[0.08]">
                          <div className="text-xs text-stone-400">Realized PnL</div>
                          <div
                            className={`font-mono text-lg sm:text-xl font-bold tabular-nums mt-1 ${
                              stats.totalRealizedPnl > 0
                                ? 'text-emerald-400'
                                : stats.totalRealizedPnl < 0
                                  ? 'text-red-400'
                                  : 'text-stone-200'
                            }`}
                          >
                            {formatUsd(stats.totalRealizedPnl, true)}
                          </div>
                          <div className="text-[11px] font-mono text-stone-500 mt-0.5 tabular-nums truncate">
                            +{formatUsd(stats.grossProfit).slice(1)} / -{formatUsd(stats.grossLoss).slice(1)}
                          </div>
                        </div>

                        <div className="p-3.5 rounded-xl bg-[#121215] border border-white/[0.08]">
                          <div className="text-xs text-stone-400">Profit Factor</div>
                          <div className="font-mono text-xl font-bold text-[#F2F0EB] tabular-nums mt-1">
                            {Number.isFinite(stats.profitFactor)
                              ? stats.profitFactor.toFixed(2)
                              : '∞'}
                          </div>
                          <div className="text-[11px] font-mono text-stone-500 mt-0.5">
                            Rasio Profit / Loss
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Detailed Metrics Table Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                    <div className="p-3 rounded-xl bg-[#121215] border border-white/[0.08]">
                      <div className="text-xs text-stone-400">Rata-rata Profit</div>
                      <div className="font-mono text-base font-bold text-emerald-400 tabular-nums mt-1">
                        +{formatUsd(stats.avgWin).slice(1)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#121215] border border-white/[0.08]">
                      <div className="text-xs text-stone-400">Rata-rata Rugi</div>
                      <div className="font-mono text-base font-bold text-red-400 tabular-nums mt-1">
                        -{formatUsd(stats.avgLoss).slice(1)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#121215] border border-white/[0.08]">
                      <div className="text-xs text-stone-400">Expectancy / Trade</div>
                      <div
                        className={`font-mono text-base font-bold tabular-nums mt-1 ${
                          stats.expectancyUsd >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                      >
                        {formatUsd(stats.expectancyUsd, true)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#121215] border border-white/[0.08]">
                      <div className="text-xs text-stone-400">Profit Terbesar</div>
                      <div className="font-mono text-base font-bold text-emerald-400 tabular-nums mt-1">
                        {formatUsd(stats.bestTradePnl, true)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-[#121215] border border-white/[0.08]">
                      <div className="text-xs text-stone-400">Rugi Terbesar</div>
                      <div className="font-mono text-base font-bold text-red-400 tabular-nums mt-1">
                        {formatUsd(stats.worstTradePnl, true)}
                      </div>
                    </div>
                  </div>

                  {/* Long vs Short Breakdown */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-[#121215] border border-white/[0.08] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-400">
                          Statistik Posisi LONG
                        </span>
                        <span className="font-mono text-xs text-stone-400 tabular-nums">
                          {stats.longTrades} Trade
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-stone-400">Win Rate LONG</span>
                        <span className="font-mono font-semibold text-stone-200 tabular-nums">
                          {stats.longWinRatePct.toFixed(1)}% ({stats.longWins}/{stats.longTrades})
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-stone-400">Total PnL LONG</span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            stats.longPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {formatUsd(stats.longPnl, true)}
                        </span>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-xl bg-[#121215] border border-white/[0.08] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-red-400">
                          Statistik Posisi SHORT
                        </span>
                        <span className="font-mono text-xs text-stone-400 tabular-nums">
                          {stats.shortTrades} Trade
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-stone-400">Win Rate SHORT</span>
                        <span className="font-mono font-semibold text-stone-200 tabular-nums">
                          {stats.shortWinRatePct.toFixed(1)}% ({stats.shortWins}/{stats.shortTrades})
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-stone-400">Total PnL SHORT</span>
                        <span
                          className={`font-mono font-bold tabular-nums ${
                            stats.shortPnl >= 0 ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {formatUsd(stats.shortPnl, true)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Cumulative Realized PnL Equity Curve */}
                  <div className="p-4 rounded-xl bg-[#121215] border border-white/[0.08] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-stone-200">
                        Kurva PnL Kumulatif ({statsPeriodLabel})
                      </div>
                    </div>
                    <EquityCurveChart points={stats.equityCurve} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const EquityCurveChart: React.FC<{
  points: Array<{ index: number; cumulativePnl: number }>;
}> = ({ points }) => {
  if (points.length === 0) {
    return (
      <div className="h-36 flex items-center justify-center text-xs text-stone-500 border border-dashed border-white/[0.08] rounded-lg">
        Kurva PnL akan muncul setelah minimal 1 order selesai ditutup dan tersimpan permanen.
      </div>
    );
  }

  const width = 600;
  const height = 150;
  const padX = 10;
  const padRight = 74;
  const padY = 16;
  const allValues = [0, ...points.map((p) => p.cumulativePnl)];
  let minVal = allValues[0];
  let maxVal = allValues[0];
  for (let i = 1; i < allValues.length; i++) {
    const v = allValues[i];
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }
  const span = Math.max(1e-6, maxVal - minVal);

  const maxRenderSamples = 320;
  const plotted: Array<{ origIdx: number; value: number }> = [];
  if (allValues.length <= maxRenderSamples) {
    for (let i = 0; i < allValues.length; i++) {
      plotted.push({ origIdx: i, value: allValues[i] });
    }
  } else {
    plotted.push({ origIdx: 0, value: allValues[0] });
    const innerCount = allValues.length - 2;
    const buckets = Math.floor((maxRenderSamples - 2) / 2);
    for (let b = 0; b < buckets; b++) {
      const start = 1 + Math.floor((b * innerCount) / buckets);
      const end = Math.min(allValues.length - 1, 1 + Math.floor(((b + 1) * innerCount) / buckets));
      if (start >= end) continue;
      let bMinIdx = start;
      let bMaxIdx = start;
      for (let i = start + 1; i < end; i++) {
        if (allValues[i] < allValues[bMinIdx]) bMinIdx = i;
        if (allValues[i] > allValues[bMaxIdx]) bMaxIdx = i;
      }
      if (bMinIdx === bMaxIdx) {
        plotted.push({ origIdx: bMinIdx, value: allValues[bMinIdx] });
      } else if (bMinIdx < bMaxIdx) {
        plotted.push({ origIdx: bMinIdx, value: allValues[bMinIdx] });
        plotted.push({ origIdx: bMaxIdx, value: allValues[bMaxIdx] });
      } else {
        plotted.push({ origIdx: bMaxIdx, value: allValues[bMaxIdx] });
        plotted.push({ origIdx: bMinIdx, value: allValues[bMinIdx] });
      }
    }
    plotted.push({ origIdx: allValues.length - 1, value: allValues[allValues.length - 1] });
  }

  const chartWidth = width - padRight;
  const totalLastIdx = Math.max(1, allValues.length - 1);
  const toX = (origIdx: number) => padX + (origIdx / totalLastIdx) * (chartWidth - padX * 2);
  const toY = (v: number) => padY + (1 - (v - minVal) / span) * (height - padY * 2);
  const zeroY = toY(0);
  const maxY = toY(maxVal);
  const minY = toY(minVal);
  const coords = plotted.map((pt) => `${toX(pt.origIdx).toFixed(1)},${toY(pt.value).toFixed(1)}`);
  const linePath = `M ${coords.join(' L ')}`;
  const areaPath = `${linePath} L ${toX(totalLastIdx).toFixed(1)},${zeroY.toFixed(1)} L ${toX(0).toFixed(1)},${zeroY.toFixed(1)} Z`;

  const lastPnl = allValues[allValues.length - 1];
  const strokeColor = lastPnl >= 0 ? '#22C58B' : '#E5484D';
  const fillColor = lastPnl >= 0 ? 'rgba(34, 197, 139, 0.16)' : 'rgba(229, 72, 77, 0.16)';
  const currentY = toY(lastPnl);
  const showAllDots = allValues.length <= 80;

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-36 overflow-visible font-mono text-[9px]"
        role="img"
        aria-label="Kurva PnL Kumulatif"
      >
        <line x1={padX} y1={maxY} x2={chartWidth - padX} y2={maxY} stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" strokeWidth="1" />
        <line x1={padX} y1={zeroY} x2={chartWidth - padX} y2={zeroY} stroke="rgba(255,255,255,0.18)" strokeDasharray="4 4" strokeWidth="1" />
        <line x1={padX} y1={minY} x2={chartWidth - padX} y2={minY} stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" strokeWidth="1" />

        <path d={areaPath} fill={fillColor} />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {showAllDots ? (
          allValues.map((v, idx) => (
            <circle
              key={idx}
              cx={toX(idx)}
              cy={toY(v)}
              r={idx === allValues.length - 1 ? 4 : 2}
              fill={idx === 0 ? '#A8A29E' : strokeColor}
            />
          ))
        ) : (
          <>
            <circle cx={toX(0)} cy={toY(allValues[0])} r={2.2} fill="#A8A29E" />
            <circle cx={toX(totalLastIdx)} cy={toY(lastPnl)} r={4} fill={strokeColor} />
          </>
        )}

        <line x1={chartWidth} y1={padY} x2={chartWidth} y2={height - padY} stroke="rgba(255,255,255,0.1)" strokeWidth="1" />

        <text x={chartWidth + 6} y={maxY + 3} fill="#A8A29E" fontSize="9">
          {formatCompactUsd(maxVal)}
        </text>
        <text x={chartWidth + 6} y={zeroY + 3} fill="#A8A29E" fontSize="9">
          $0
        </text>
        <text x={chartWidth + 6} y={minY + 3} fill="#A8A29E" fontSize="9">
          {formatCompactUsd(minVal)}
        </text>

        <line
          x1={padX}
          y1={currentY}
          x2={chartWidth}
          y2={currentY}
          stroke={strokeColor}
          strokeDasharray="2 2"
          strokeWidth="1.2"
        />
        <rect
          x={chartWidth + 4}
          y={currentY - 8}
          width={66}
          height={16}
          rx={3}
          fill={strokeColor}
        />
        <text
          x={chartWidth + 37}
          y={currentY + 3.5}
          fill="#0B0B0D"
          fontWeight="bold"
          fontSize="9"
          textAnchor="middle"
        >
          {formatCompactUsd(lastPnl)}
        </text>
      </svg>
    </div>
  );
};
