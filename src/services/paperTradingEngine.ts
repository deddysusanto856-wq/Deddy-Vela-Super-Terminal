import type { Candle, MarketType } from '../types/market';
import type {
  EquityCurvePoint,
  PaperCloseReason,
  PaperOrder,
  PaperOrderSide,
  PaperPeriodPnlSummary,
  PaperStatsTimeframe,
  PaperTradingStats,
} from '../types/paperTrading';
import { validateTargetsForOrdersDetailed } from '../validation/paperTradingValidation';

export const DEFAULT_PAPER_BALANCE = 10_000;
export const MAX_MULTI_POSITIONS_PER_SUBMIT = 2_000;

export function getPaperAssetKey(
  symbol: string,
  market: MarketType,
  sourceId?: string,
): string {
  const normSource = sourceId?.trim().toLowerCase();
  const base = `${symbol.toUpperCase()}_${market}`;
  if (normSource && normSource !== 'binance') {
    return `${normSource}:${base}`;
  }
  return base;
}

export function computeMaxPositionsByMargin(
  availableBalance: number,
  marginPerPosition: number,
): number {
  if (
    !Number.isFinite(availableBalance) ||
    !Number.isFinite(marginPerPosition) ||
    availableBalance <= 0 ||
    marginPerPosition <= 0
  ) {
    return 0;
  }
  return Math.max(0, Math.floor((availableBalance + 1e-6) / marginPerPosition));
}

export function computeOrderPnl(
  side: PaperOrderSide,
  entryPrice: number,
  markOrExitPrice: number,
  quantity: number,
  marginUsd: number,
): { pnlUsd: number; roePct: number } {
  if (
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(markOrExitPrice) ||
    !Number.isFinite(quantity) ||
    !Number.isFinite(marginUsd) ||
    entryPrice <= 0 ||
    markOrExitPrice <= 0 ||
    quantity <= 0 ||
    marginUsd <= 0
  ) {
    return { pnlUsd: 0, roePct: 0 };
  }
  const diff = side === 'LONG' ? markOrExitPrice - entryPrice : entryPrice - markOrExitPrice;
  const pnlUsd = diff * quantity;
  const roePct = (pnlUsd / marginUsd) * 100;
  return { pnlUsd, roePct };
}

export function computeUnrealizedPnl(
  order: PaperOrder,
  markPrice: number,
): { pnlUsd: number; roePct: number } {
  return computeOrderPnl(order.side, order.entryPrice, markPrice, order.quantity, order.marginUsd);
}

/**
 * Shared-wallet paper model: maintenance margin is 10% of each position's
 * initial-margin equivalent at its current mark price. The open portfolio
 * shares one equity pool; this is a transparent simulation policy rather
 * than an exchange-specific maintenance tier schedule.
 */
export const PAPER_MAINTENANCE_MARGIN_RESERVE = 0.1;

export function getPaperMaintenanceMarginRate(leverage: number): number | null {
  if (!Number.isFinite(leverage) || leverage < 1) return null;
  const rate = PAPER_MAINTENANCE_MARGIN_RESERVE / leverage;
  return Number.isFinite(rate) && rate > 0 && rate < 1 ? rate : null;
}

/**
 * Solve the portfolio-wide cross-margin liquidation threshold for one asset.
 * Equity is wallet balance plus mark-to-market PnL across every open position;
 * maintenance is aggregated across the same portfolio. A missing mark or
 * malformed open position fails closed instead of understating account risk.
 */
export interface CrossMarginLiquidationLevel {
  price: number;
  direction: 'below' | 'above';
}

export function computeCrossMarginLiquidationLevel(
  targetOrder: PaperOrder,
  portfolioOrders: readonly PaperOrder[],
  accountBalance: number,
  markPrices: Readonly<Record<string, number>>,
): CrossMarginLiquidationLevel | null {
  if (
    targetOrder.status !== 'open' ||
    !Number.isFinite(accountBalance) ||
    !Number.isFinite(targetOrder.quantity) ||
    targetOrder.quantity <= 0 ||
    !Number.isFinite(targetOrder.entryPrice) ||
    targetOrder.entryPrice <= 0 ||
    !Number.isFinite(targetOrder.leverage) ||
    targetOrder.leverage < 1 ||
    typeof targetOrder.orderId !== 'string' ||
    !targetOrder.orderId.trim()
  ) {
    return null;
  }

  const targetAssetKey = getPaperAssetKey(
    targetOrder.symbol,
    targetOrder.market,
    targetOrder.sourceId,
  );
  const positionsById = new Map<string, PaperOrder>();
  for (const order of portfolioOrders) {
    if (order.status !== 'open') continue;
    if (typeof order.orderId !== 'string' || !order.orderId.trim()) return null;
    // Duplicate IDs are ambiguous portfolio data; do not silently undercount exposure.
    if (positionsById.has(order.orderId)) return null;
    positionsById.set(order.orderId, order);
  }
  // The target argument is authoritative when it is already in the portfolio.
  positionsById.set(targetOrder.orderId, targetOrder);
  const positions = [...positionsById.values()];

  let fixedUnrealizedPnl = 0;
  let fixedMaintenanceMargin = 0;
  let sameAssetPnlConstant = 0;
  let sameAssetPnlPriceCoefficient = 0;
  let sameAssetMaintenancePriceCoefficient = 0;

  for (const order of positions) {
    if (order.status !== 'open') continue;
    if (
      !Number.isFinite(order.quantity) ||
      order.quantity <= 0 ||
      !Number.isFinite(order.entryPrice) ||
      order.entryPrice <= 0 ||
      !Number.isFinite(order.marginUsd) ||
      order.marginUsd <= 0 ||
      !Number.isFinite(order.leverage) ||
      order.leverage < 1 ||
      (order.side !== 'LONG' && order.side !== 'SHORT')
    ) {
      return null;
    }

    const maintenanceRate = getPaperMaintenanceMarginRate(order.leverage);
    if (maintenanceRate === null) return null;

    const quantity = order.quantity;
    const isTargetAsset =
      getPaperAssetKey(order.symbol, order.market, order.sourceId) === targetAssetKey;
    if (isTargetAsset) {
      const direction = order.side === 'LONG' ? 1 : -1;
      sameAssetPnlPriceCoefficient += direction * quantity;
      sameAssetPnlConstant -= direction * quantity * order.entryPrice;
      sameAssetMaintenancePriceCoefficient += maintenanceRate * quantity;
      continue;
    }

    const assetKey = getPaperAssetKey(order.symbol, order.market, order.sourceId);
    const markPrice = markPrices[assetKey];
    if (!Number.isFinite(markPrice) || markPrice <= 0) return null;
    const pnl = computeOrderPnl(
      order.side,
      order.entryPrice,
      markPrice,
      quantity,
      order.marginUsd,
    );
    if (!Number.isFinite(pnl.pnlUsd)) return null;
    fixedUnrealizedPnl += pnl.pnlUsd;
    fixedMaintenanceMargin += maintenanceRate * markPrice * quantity;
  }

  // The root occurs where shared equity equals total maintenance margin.
  const slope = sameAssetPnlPriceCoefficient - sameAssetMaintenancePriceCoefficient;
  if (!Number.isFinite(slope) || Math.abs(slope) < 1e-12) return null;
  const intercept =
    accountBalance + fixedUnrealizedPnl + sameAssetPnlConstant - fixedMaintenanceMargin;
  const liquidationPrice = -intercept / slope;
  if (!Number.isFinite(liquidationPrice) || liquidationPrice <= 0) return null;

  return {
    price: liquidationPrice,
    direction: slope > 0 ? 'below' : 'above',
  };
}

export function computeCrossMarginLiquidationPrice(
  targetOrder: PaperOrder,
  portfolioOrders: readonly PaperOrder[],
  accountBalance: number,
  markPrices: Readonly<Record<string, number>>,
): number | null {
  return computeCrossMarginLiquidationLevel(
    targetOrder,
    portfolioOrders,
    accountBalance,
    markPrices,
  )?.price ?? null;
}

export function computeOrdersProjectedPnl(
  orders: PaperOrder[],
  targetPrice: number,
): { pnlUsd: number; roePct: number } | null {
  if (!Number.isFinite(targetPrice) || targetPrice <= 0 || orders.length === 0) {
    return null;
  }
  let totalPnlUsd = 0;
  let totalMarginUsd = 0;
  let validCount = 0;

  for (const o of orders) {
    if (
      o.status !== 'open' ||
      !Number.isFinite(o.entryPrice) ||
      o.entryPrice <= 0 ||
      !Number.isFinite(o.quantity) ||
      o.quantity <= 0
    ) {
      continue;
    }
    const { pnlUsd } = computeOrderPnl(
      o.side,
      o.entryPrice,
      targetPrice,
      o.quantity,
      o.marginUsd,
    );
    totalPnlUsd += pnlUsd;
    totalMarginUsd += Number.isFinite(o.marginUsd) && o.marginUsd > 0 ? o.marginUsd : 0;
    validCount += 1;
  }

  if (validCount === 0) return null;
  const roePct = totalMarginUsd > 0 ? (totalPnlUsd / totalMarginUsd) * 100 : 0;
  return { pnlUsd: totalPnlUsd, roePct };
}

export function createPaperOrder(params: {
  symbol: string;
  market: MarketType;
  side: PaperOrderSide;
  lots: number;
  leverage: number;
  entryPrice: number;
  takeProfit?: number | null;
  stopLoss?: number | null;
  nowMs?: number;
  orderId?: string;
  sourceId?: string;
  finNative?: string;
}): PaperOrder {
  const nowMs = params.nowMs ?? Date.now();
  const lots = Math.max(1e-8, Number(params.lots ?? 1));
  const leverage = Math.max(1, Math.min(100, Math.round(Number(params.leverage))));
  const entryPrice = Number(params.entryPrice);
  const quantity = lots; // 1 lot = 1 unit of asset, equal to asset price at that time
  const notional = quantity * entryPrice;
  const marginUsd = leverage > 0 ? notional / leverage : notional;
  const orderId =
    params.orderId ?? `pt_${nowMs}_${Math.random().toString(36).slice(2, 8)}`;
  const cleanSource = params.sourceId?.trim().toLowerCase();
  const order: PaperOrder = {
    orderId,
    symbol: params.symbol.trim().toUpperCase(),
    market: params.market,
    side: params.side,
    status: 'open',
    marginUsd,
    leverage,
    quantity,
    entryPrice,
    exitPrice: null,
    takeProfit:
      typeof params.takeProfit === 'number' && Number.isFinite(params.takeProfit) && params.takeProfit > 0
        ? params.takeProfit
        : null,
    stopLoss:
      typeof params.stopLoss === 'number' && Number.isFinite(params.stopLoss) && params.stopLoss > 0
        ? params.stopLoss
        : null,
    // Open-position liquidation levels are derived dynamically from shared account equity.
    // This legacy-compatible field is populated only after an actual LIQ settlement.
    liquidationPrice: null,
    realizedPnlUsd: 0,
    roePct: 0,
    closeReason: 'OPEN',
    openedAtMs: nowMs,
    closedAtMs: null,
  };
  if (cleanSource && cleanSource !== 'binance') {
    order.sourceId = cleanSource;
    if (params.finNative?.trim()) {
      order.finNative = params.finNative.trim();
    }
  }
  return order;
}

export function createPaperOrders(params: {
  symbol: string;
  market: MarketType;
  side: PaperOrderSide;
  lotsPerOrder: number;
  positionCount: number;
  leverage: number;
  entryPrice: number;
  takeProfit?: number | null;
  stopLoss?: number | null;
  nowMs?: number;
  sourceId?: string;
  finNative?: string;
}): PaperOrder[] {
  const baseMs = params.nowMs ?? Date.now();
  const count = Math.max(
    1,
    Math.min(MAX_MULTI_POSITIONS_PER_SUBMIT, Math.round(Number(params.positionCount || 1))),
  );
  const list: PaperOrder[] = [];
  for (let i = 0; i < count; i++) {
    const orderId =
      count === 1
        ? `pt_${baseMs}_${Math.random().toString(36).slice(2, 8)}`
        : `pt_${baseMs}_${i}_${Math.random().toString(36).slice(2, 7)}`;
    list.push(
      createPaperOrder({
        symbol: params.symbol,
        market: params.market,
        side: params.side,
        lots: params.lotsPerOrder,
        leverage: params.leverage,
        entryPrice: params.entryPrice,
        takeProfit: params.takeProfit,
        stopLoss: params.stopLoss,
        nowMs: baseMs,
        orderId,
        sourceId: params.sourceId,
        finNative: params.finNative,
      }),
    );
  }
  return list;
}

export function closePaperOrder(
  order: PaperOrder,
  exitPrice: number,
  closeReason: Exclude<PaperCloseReason, 'OPEN'>,
  nowMs = Date.now(),
): PaperOrder {
  const { pnlUsd: rawPnl } = computeOrderPnl(
    order.side,
    order.entryPrice,
    exitPrice,
    order.quantity,
    order.marginUsd,
  );
  // Cross-margin liquidation is charged to the shared account equity, not
  // capped at this position's isolated margin allocation.
  const realizedPnlUsd = rawPnl;
  const roePct = order.marginUsd > 0 ? (realizedPnlUsd / order.marginUsd) * 100 : 0;

  return {
    ...order,
    status: 'closed',
    exitPrice,
    realizedPnlUsd,
    roePct,
    closeReason,
    closedAtMs: nowMs,
  };
}

export interface OrderPriceEnvelope {
  min: number;
  max: number;
  updatedAtMs?: number;
}

export interface OrderEnvelopeTracker {
  orderId: string;
  trackingStartMs: number;
  min: number;
  max: number;
  updatedAtMs: number;
  entryBarTimeSec: number | null;
  entryBarBaselineHigh: number;
  entryBarBaselineLow: number;
}

export function createOrderEnvelopeTracker(
  orderId: string,
  initialPrice: number,
  trackingStartMs: number,
  activeCandle?: Candle | null,
): OrderEnvelopeTracker {
  const validPx = Number.isFinite(initialPrice) && initialPrice > 0;
  return {
    orderId,
    trackingStartMs,
    min: validPx ? initialPrice : Infinity,
    max: validPx ? initialPrice : -Infinity,
    updatedAtMs: validPx ? trackingStartMs : 0,
    entryBarTimeSec: activeCandle ? Number(activeCandle.time) : null,
    entryBarBaselineHigh:
      activeCandle && Number.isFinite(activeCandle.high) ? activeCandle.high : -Infinity,
    entryBarBaselineLow:
      activeCandle && Number.isFinite(activeCandle.low) ? activeCandle.low : Infinity,
  };
}

export function advanceOrderEnvelopeTracker(
  tracker: OrderEnvelopeTracker,
  input: {
    livePrice?: number | null;
    eventTimeMs?: number;
    candleBars?: ReadonlyArray<Candle>;
  },
): OrderPriceEnvelope | null {
  const evtMs =
    typeof input.eventTimeMs === 'number' && Number.isFinite(input.eventTimeMs)
      ? input.eventTimeMs
      : Date.now();

  if (
    typeof input.livePrice === 'number' &&
    Number.isFinite(input.livePrice) &&
    input.livePrice > 0 &&
    evtMs >= tracker.trackingStartMs
  ) {
    if (input.livePrice < tracker.min) tracker.min = input.livePrice;
    if (input.livePrice > tracker.max) tracker.max = input.livePrice;
    if (evtMs > tracker.updatedAtMs) tracker.updatedAtMs = evtMs;
  }

  if (input.candleBars && input.candleBars.length > 0) {
    for (let i = 0; i < input.candleBars.length; i++) {
      const bar = input.candleBars[i];
      if (!bar) continue;
      const barTimeSec = Number(bar.time);
      if (!Number.isFinite(barTimeSec) || !Number.isFinite(bar.low) || !Number.isFinite(bar.high)) {
        continue;
      }
      if (bar.low <= 0 || bar.high <= 0) continue;

      const barOpenMs = barTimeSec * 1000;
      if (barOpenMs >= tracker.trackingStartMs) {
        if (bar.low < tracker.min) tracker.min = bar.low;
        if (bar.high > tracker.max) tracker.max = bar.high;
        const touchMs = Math.max(barOpenMs, evtMs);
        if (touchMs > tracker.updatedAtMs) tracker.updatedAtMs = touchMs;
      } else if (tracker.entryBarTimeSec !== null && barTimeSec === tracker.entryBarTimeSec) {
        // Only count post-entry expansion of the candle that was already active when order opened
        if (bar.high > tracker.entryBarBaselineHigh) {
          tracker.entryBarBaselineHigh = bar.high;
          if (bar.high > tracker.max) tracker.max = bar.high;
          if (evtMs > tracker.updatedAtMs) tracker.updatedAtMs = evtMs;
        }
        if (bar.low < tracker.entryBarBaselineLow) {
          tracker.entryBarBaselineLow = bar.low;
          if (bar.low < tracker.min) tracker.min = bar.low;
          if (evtMs > tracker.updatedAtMs) tracker.updatedAtMs = evtMs;
        }
      }
    }
  }

  if (
    !Number.isFinite(tracker.min) ||
    !Number.isFinite(tracker.max) ||
    tracker.min <= 0 ||
    tracker.max <= 0 ||
    tracker.updatedAtMs < tracker.trackingStartMs
  ) {
    return null;
  }

  return {
    min: tracker.min,
    max: tracker.max,
    updatedAtMs: tracker.updatedAtMs,
  };
}

function hitAtOrBelow(price: number, target: number): boolean {
  const tol = Math.max(1e-12, Math.abs(target) * 1e-12);
  return price <= target + tol;
}

function hitAtOrAbove(price: number, target: number): boolean {
  const tol = Math.max(1e-12, Math.abs(target) * 1e-12);
  return price >= target - tol;
}

export function evaluateAutoTriggers(
  openOrders: PaperOrder[],
  priceByAssetKey: Record<string, number>,
  nowMs = Date.now(),
  priceUpdatedAtByAssetKey?: Record<string, number>,
  priceRangeByOrderOrAsset?: Record<string, OrderPriceEnvelope>,
  accountBalance?: number,
): { remainingOpen: PaperOrder[]; triggeredClosed: PaperOrder[] } {
  const remainingOpen: PaperOrder[] = [];
  const triggeredClosed: PaperOrder[] = [];
  // Recalculate cross-margin after each close. This prevents a batch of
  // positions from all liquidating against the same pre-close equity snapshot.
  let portfolioOrders = openOrders.filter((order) => order.status === 'open');
  let simulatedBalance =
    typeof accountBalance === 'number' && Number.isFinite(accountBalance)
      ? accountBalance
      : null;

  const settleIntoSimulation = (closed: PaperOrder) => {
    triggeredClosed.push(closed);
    portfolioOrders = portfolioOrders.filter((item) => item.orderId !== closed.orderId);
    if (simulatedBalance !== null) {
      simulatedBalance += closed.realizedPnlUsd;
    }
  };

  for (const order of openOrders) {
    if (order.status !== 'open') continue;
    const key = getPaperAssetKey(order.symbol, order.market, order.sourceId);
    const livePrice = priceByAssetKey[key];
    const hasLivePrice = Number.isFinite(livePrice) && livePrice > 0;
    const envelope = priceRangeByOrderOrAsset?.[order.orderId] ?? priceRangeByOrderOrAsset?.[key];

    const assetUpdatedAt = priceUpdatedAtByAssetKey?.[key];
    const hasFreshAssetTick = priceUpdatedAtByAssetKey
      ? hasLivePrice &&
        typeof assetUpdatedAt === 'number' &&
        Number.isFinite(assetUpdatedAt) &&
        assetUpdatedAt >= order.openedAtMs
      : hasLivePrice;

    const hasValidEnvelope =
      envelope !== undefined &&
      Number.isFinite(envelope.min) &&
      Number.isFinite(envelope.max) &&
      envelope.min > 0 &&
      envelope.max > 0 &&
      (envelope.updatedAtMs === undefined ||
        (Number.isFinite(envelope.updatedAtMs) && envelope.updatedAtMs >= order.openedAtMs));

    if (!hasFreshAssetTick && !hasValidEnvelope) {
      remainingOpen.push(order);
      continue;
    }

    let effLow = Infinity;
    let effHigh = -Infinity;
    if (hasFreshAssetTick && hasLivePrice) {
      effLow = livePrice;
      effHigh = livePrice;
    }
    if (hasValidEnvelope && envelope) {
      effLow = Math.min(effLow, envelope.min);
      effHigh = Math.max(effHigh, envelope.max);
    }

    if (!Number.isFinite(effLow) || !Number.isFinite(effHigh) || effLow <= 0 || effHigh <= 0) {
      remainingOpen.push(order);
      continue;
    }

    // 1. Cross-margin liquidation has priority over user SL/TP.
    // Liquidation is portfolio-scoped. Without the shared wallet balance,
    // do not substitute a legacy per-position isolated liquidation threshold.
    const liquidationLevel =
      simulatedBalance !== null
        ? computeCrossMarginLiquidationLevel(
            order,
            portfolioOrders,
            simulatedBalance,
            priceByAssetKey,
          )
        : null;
    if (liquidationLevel && liquidationLevel.price > 0) {
      const liqHit =
        liquidationLevel.direction === 'below'
          ? hitAtOrBelow(effLow, liquidationLevel.price)
          : hitAtOrAbove(effHigh, liquidationLevel.price);
      if (liqHit) {
        const crossedFromSafeSide =
          liquidationLevel.direction === 'below'
            ? effHigh >= liquidationLevel.price
            : effLow <= liquidationLevel.price;
        const liquidationFillPrice = crossedFromSafeSide
          ? liquidationLevel.price
          : hasFreshAssetTick && hasLivePrice
            ? livePrice
            : liquidationLevel.direction === 'below'
              ? effHigh
              : effLow;
        settleIntoSimulation({
          ...closePaperOrder(order, liquidationFillPrice, 'LIQ', nowMs),
          liquidationPrice: liquidationLevel.price,
        });
        continue;
      }
    }

    // 2. Check Stop Loss.
    if (order.stopLoss !== null) {
      const slHit =
        order.side === 'LONG'
          ? hitAtOrBelow(effLow, order.stopLoss)
          : hitAtOrAbove(effHigh, order.stopLoss);
      if (slHit) {
        settleIntoSimulation(closePaperOrder(order, order.stopLoss, 'SL', nowMs));
        continue;
      }
    }

    // 3. Check Take Profit.
    if (order.takeProfit !== null) {
      const tpHit =
        order.side === 'LONG'
          ? hitAtOrAbove(effHigh, order.takeProfit)
          : hitAtOrBelow(effLow, order.takeProfit);
      if (tpHit) {
        settleIntoSimulation(closePaperOrder(order, order.takeProfit, 'TP', nowMs));
        continue;
      }
    }

    remainingOpen.push(order);
  }

  return { remainingOpen, triggeredClosed };
}

export function validateTargetsForOrders(
  targetOrders: PaperOrder[],
  refPrice: number,
  nextTp: number | null | undefined,
  nextSl: number | null | undefined,
): string | null {
  const res = validateTargetsForOrdersDetailed(targetOrders, refPrice, nextTp, nextSl);
  return res.ok ? null : res.error;
}

export function applyAssetOrderTargets(
  orders: PaperOrder[],
  params: {
    symbol: string;
    market: MarketType;
    sourceId?: string;
    takeProfit: number | null | undefined;
    stopLoss: number | null | undefined;
    sideFilter?: PaperOrderSide | 'ALL';
    excludeOrderIds?: Set<string>;
  },
): {
  nextOrders: PaperOrder[];
  updatedTargets: Array<{
    orderId: string;
    takeProfit: number | null;
    stopLoss: number | null;
  }>;
} {
  const normSymbol = params.symbol.trim().toUpperCase();
  const targetKey = getPaperAssetKey(normSymbol, params.market, params.sourceId);
  const updatedTargets: Array<{
    orderId: string;
    takeProfit: number | null;
    stopLoss: number | null;
  }> = [];

  const nextOrders = orders.map((o) => {
    if (o.status !== 'open') return o;
    if (getPaperAssetKey(o.symbol, o.market, o.sourceId) !== targetKey) {
      return o;
    }
    if (params.sideFilter && params.sideFilter !== 'ALL' && o.side !== params.sideFilter) {
      return o;
    }
    if (params.excludeOrderIds?.has(o.orderId)) {
      return o;
    }

    const nextTp =
      params.takeProfit === undefined
        ? o.takeProfit
        : params.takeProfit !== null && Number.isFinite(params.takeProfit) && params.takeProfit > 0
        ? params.takeProfit
        : null;
    const nextSl =
      params.stopLoss === undefined
        ? o.stopLoss
        : params.stopLoss !== null && Number.isFinite(params.stopLoss) && params.stopLoss > 0
        ? params.stopLoss
        : null;

    updatedTargets.push({
      orderId: o.orderId,
      takeProfit: nextTp,
      stopLoss: nextSl,
    });

    if (nextTp === o.takeProfit && nextSl === o.stopLoss) {
      return o;
    }

    return {
      ...o,
      takeProfit: nextTp,
      stopLoss: nextSl,
    };
  });

  return { nextOrders, updatedTargets };
}

export interface AggregatedOrderTargetLevel {
  price: number;
  pnlUsd: number;
  orderCount: number;
}

export interface AggregatedOpenOrderGroup {
  groupKey: string;
  symbol: string;
  market: MarketType;
  sourceId?: string;
  side: PaperOrderSide;
  orderCount: number;
  avgEntryPrice: number;
  minEntryPrice: number;
  maxEntryPrice: number;
  totalLots: number;
  totalMarginUsd: number;
  unrealizedPnlUsd: number;
  roePct: number;
  takeProfitLevels: AggregatedOrderTargetLevel[];
  stopLossLevels: AggregatedOrderTargetLevel[];
}

export function aggregateOpenOrders(
  orders: PaperOrder[],
  markPriceSource: number | Record<string, number>,
): AggregatedOpenOrderGroup[] {
  const buckets = new Map<string, PaperOrder[]>();

  for (const order of orders) {
    if (order.status !== 'open') continue;
    if (
      !Number.isFinite(order.entryPrice) ||
      order.entryPrice <= 0 ||
      !Number.isFinite(order.quantity) ||
      order.quantity <= 0
    ) {
      continue;
    }
    const sym = order.symbol.trim().toUpperCase();
    const key = `${getPaperAssetKey(sym, order.market, order.sourceId)}_${order.side}`;
    const arr = buckets.get(key);
    if (arr) {
      arr.push(order);
    } else {
      buckets.set(key, [order]);
    }
  }

  const groups: AggregatedOpenOrderGroup[] = [];

  for (const [groupKey, groupOrders] of buckets.entries()) {
    const first = groupOrders[0];
    const sym = first.symbol.trim().toUpperCase();
    const assetKey = getPaperAssetKey(sym, first.market, first.sourceId);
    const rawMark =
      typeof markPriceSource === 'number'
        ? markPriceSource
        : markPriceSource[assetKey];

    let totalLots = 0;
    let totalNotional = 0;
    let totalMarginUsd = 0;
    let unrealizedPnlUsd = 0;
    let minEntryPrice = first.entryPrice;
    let maxEntryPrice = first.entryPrice;

    const tpMap = new Map<number, { pnlUsd: number; orderCount: number }>();
    const slMap = new Map<number, { pnlUsd: number; orderCount: number }>();

    for (const o of groupOrders) {
      const mark =
        Number.isFinite(rawMark) && rawMark > 0 ? rawMark : o.entryPrice;
      totalLots += o.quantity;
      totalNotional += o.entryPrice * o.quantity;
      totalMarginUsd += Number.isFinite(o.marginUsd) && o.marginUsd > 0 ? o.marginUsd : 0;
      unrealizedPnlUsd += computeUnrealizedPnl(o, mark).pnlUsd;
      if (o.entryPrice < minEntryPrice) minEntryPrice = o.entryPrice;
      if (o.entryPrice > maxEntryPrice) maxEntryPrice = o.entryPrice;

      if (o.takeProfit !== null && Number.isFinite(o.takeProfit) && o.takeProfit > 0) {
        const { pnlUsd } = computeOrderPnl(
          o.side,
          o.entryPrice,
          o.takeProfit,
          o.quantity,
          o.marginUsd,
        );
        const cur = tpMap.get(o.takeProfit);
        if (cur) {
          cur.pnlUsd += pnlUsd;
          cur.orderCount += 1;
        } else {
          tpMap.set(o.takeProfit, { pnlUsd, orderCount: 1 });
        }
      }

      if (o.stopLoss !== null && Number.isFinite(o.stopLoss) && o.stopLoss > 0) {
        const { pnlUsd } = computeOrderPnl(
          o.side,
          o.entryPrice,
          o.stopLoss,
          o.quantity,
          o.marginUsd,
        );
        const cur = slMap.get(o.stopLoss);
        if (cur) {
          cur.pnlUsd += pnlUsd;
          cur.orderCount += 1;
        } else {
          slMap.set(o.stopLoss, { pnlUsd, orderCount: 1 });
        }
      }
    }

    const avgEntryPrice = totalLots > 0 ? totalNotional / totalLots : first.entryPrice;
    const roePct = totalMarginUsd > 0 ? (unrealizedPnlUsd / totalMarginUsd) * 100 : 0;

    const takeProfitLevels = Array.from(tpMap.entries())
      .map(([price, info]) => ({ price, pnlUsd: info.pnlUsd, orderCount: info.orderCount }))
      .sort((a, b) => a.price - b.price);

    const stopLossLevels = Array.from(slMap.entries())
      .map(([price, info]) => ({ price, pnlUsd: info.pnlUsd, orderCount: info.orderCount }))
      .sort((a, b) => a.price - b.price);

    groups.push({
      groupKey,
      symbol: sym,
      market: first.market,
      sourceId: first.sourceId,
      side: first.side,
      orderCount: groupOrders.length,
      avgEntryPrice,
      minEntryPrice,
      maxEntryPrice,
      totalLots,
      totalMarginUsd,
      unrealizedPnlUsd,
      roePct,
      takeProfitLevels,
      stopLossLevels,
    });
  }

  return groups;
}

export function computePaperTradingStats(
  closedOrders: PaperOrder[],
  _initialBalance = DEFAULT_PAPER_BALANCE,
): PaperTradingStats {
  const chronological = [...closedOrders]
    .filter((o) => o.status === 'closed')
    .sort((a, b) => (a.closedAtMs ?? a.openedAtMs) - (b.closedAtMs ?? b.openedAtMs));

  let winCount = 0;
  let lossCount = 0;
  let breakevenCount = 0;
  let totalRealizedPnl = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let bestTradePnl = 0;
  let worstTradePnl = 0;

  let longTrades = 0;
  let longWins = 0;
  let longPnl = 0;
  let shortTrades = 0;
  let shortWins = 0;
  let shortPnl = 0;

  let cumulativePnl = 0;

  const equityCurve: EquityCurvePoint[] = [];

  chronological.forEach((order, idx) => {
    const pnl = Number.isFinite(order.realizedPnlUsd) ? order.realizedPnlUsd : 0;
    totalRealizedPnl += pnl;
    if (pnl > 0) {
      winCount += 1;
      grossProfit += pnl;
    } else if (pnl < 0) {
      lossCount += 1;
      grossLoss += Math.abs(pnl);
    } else {
      breakevenCount += 1;
    }

    if (idx === 0 || pnl > bestTradePnl) bestTradePnl = pnl;
    if (idx === 0 || pnl < worstTradePnl) worstTradePnl = pnl;

    if (order.side === 'LONG') {
      longTrades += 1;
      longPnl += pnl;
      if (pnl > 0) longWins += 1;
    } else {
      shortTrades += 1;
      shortPnl += pnl;
      if (pnl > 0) shortWins += 1;
    }

    cumulativePnl += pnl;

    equityCurve.push({
      index: idx + 1,
      closedAtMs: order.closedAtMs ?? order.openedAtMs,
      cumulativePnl,
      tradePnl: pnl,
      symbol: order.symbol,
    });
  });

  const totalTrades = chronological.length;
  const winRatePct = totalTrades > 0 ? (winCount / totalTrades) * 100 : 0;
  const profitFactor =
    grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? Infinity : 0;
  const avgWin = winCount > 0 ? grossProfit / winCount : 0;
  const avgLoss = lossCount > 0 ? grossLoss / lossCount : 0;
  const expectancyUsd = totalTrades > 0 ? totalRealizedPnl / totalTrades : 0;
  const longWinRatePct = longTrades > 0 ? (longWins / longTrades) * 100 : 0;
  const shortWinRatePct = shortTrades > 0 ? (shortWins / shortTrades) * 100 : 0;

  return {
    totalTrades,
    winCount,
    lossCount,
    breakevenCount,
    winRatePct,
    totalRealizedPnl,
    grossProfit,
    grossLoss,
    profitFactor,
    avgWin,
    avgLoss,
    expectancyUsd,
    bestTradePnl,
    worstTradePnl,
    longTrades,
    longWins,
    longWinRatePct,
    longPnl,
    shortTrades,
    shortWins,
    shortWinRatePct,
    shortPnl,
    equityCurve,
  };
}

const WITA_OFFSET_MS = 8 * 3600 * 1000;
const DAY_MS = 24 * 3600 * 1000;

export const PAPER_STATS_TIMEFRAMES: ReadonlyArray<{
  timeframe: PaperStatsTimeframe;
  label: string;
}> = [
  { timeframe: 'today', label: 'Hari Ini' },
  { timeframe: '1w', label: '1 Minggu' },
  { timeframe: '1m', label: '1 Bulan' },
  { timeframe: '1y', label: '1 Tahun' },
  { timeframe: 'all', label: 'Seumur Hidup' },
];

export function getPaperStatsTimeframeStartMs(
  timeframe: PaperStatsTimeframe,
  nowMs = Date.now(),
): number | null {
  if (timeframe === 'all') return null;
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (timeframe === 'today') {
    const wita = new Date(safeNow + WITA_OFFSET_MS);
    return (
      Date.UTC(wita.getUTCFullYear(), wita.getUTCMonth(), wita.getUTCDate()) -
      WITA_OFFSET_MS
    );
  }
  if (timeframe === '1w') return safeNow - 7 * DAY_MS;
  if (timeframe === '1m') return safeNow - 30 * DAY_MS;
  return safeNow - 365 * DAY_MS;
}

export function filterClosedOrdersByTimeframe(
  orders: PaperOrder[],
  timeframe: PaperStatsTimeframe,
  nowMs = Date.now(),
): PaperOrder[] {
  const startMs = getPaperStatsTimeframeStartMs(timeframe, nowMs);
  return orders.filter((order) => {
    if (order.status !== 'closed') return false;
    if (startMs === null) return true;
    const closedMs = order.closedAtMs ?? order.openedAtMs;
    return Number.isFinite(closedMs) && closedMs >= startMs;
  });
}

export function computePeriodPnlSummaries(
  orders: PaperOrder[],
  nowMs = Date.now(),
): PaperPeriodPnlSummary[] {
  const startToday = getPaperStatsTimeframeStartMs('today', nowMs)!;
  const start1w = getPaperStatsTimeframeStartMs('1w', nowMs)!;
  const start1m = getPaperStatsTimeframeStartMs('1m', nowMs)!;
  const start1y = getPaperStatsTimeframeStartMs('1y', nowMs)!;

  const acc = {
    today: { pnl: 0, count: 0, wins: 0 },
    '1w': { pnl: 0, count: 0, wins: 0 },
    '1m': { pnl: 0, count: 0, wins: 0 },
    '1y': { pnl: 0, count: 0, wins: 0 },
    all: { pnl: 0, count: 0, wins: 0 },
  };

  for (const order of orders) {
    if (order.status !== 'closed') continue;
    const pnl = Number.isFinite(order.realizedPnlUsd) ? order.realizedPnlUsd : 0;
    const isWin = pnl > 0 ? 1 : 0;
    const closedMs = order.closedAtMs ?? order.openedAtMs;

    acc.all.pnl += pnl;
    acc.all.count += 1;
    acc.all.wins += isWin;

    if (!Number.isFinite(closedMs)) continue;
    if (closedMs >= start1y) {
      acc['1y'].pnl += pnl;
      acc['1y'].count += 1;
      acc['1y'].wins += isWin;
    }
    if (closedMs >= start1m) {
      acc['1m'].pnl += pnl;
      acc['1m'].count += 1;
      acc['1m'].wins += isWin;
    }
    if (closedMs >= start1w) {
      acc['1w'].pnl += pnl;
      acc['1w'].count += 1;
      acc['1w'].wins += isWin;
    }
    if (closedMs >= startToday) {
      acc.today.pnl += pnl;
      acc.today.count += 1;
      acc.today.wins += isWin;
    }
  }

  return PAPER_STATS_TIMEFRAMES.map(({ timeframe, label }) => {
    const bucket = acc[timeframe];
    return {
      timeframe,
      label,
      totalPnlUsd: bucket.pnl,
      tradeCount: bucket.count,
      winCount: bucket.wins,
      winRatePct: bucket.count > 0 ? (bucket.wins / bucket.count) * 100 : 0,
    };
  });
}

export function getWitaDateString(ms: number): string {
  const wita = new Date(ms + WITA_OFFSET_MS);
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${wita.getUTCFullYear()}-${pad(wita.getUTCMonth() + 1)}-${pad(wita.getUTCDate())}`;
}

export function getWitaMonthString(ms: number): string {
  const wita = new Date(ms + WITA_OFFSET_MS);
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return `${wita.getUTCFullYear()}-${pad(wita.getUTCMonth() + 1)}`;
}

export function getWitaYearString(ms: number): string {
  const wita = new Date(ms + WITA_OFFSET_MS);
  return `${wita.getUTCFullYear()}`;
}

export function filterClosedOrdersByDate(orders: PaperOrder[], dateStr: string): PaperOrder[] {
  return orders.filter((order) => {
    if (order.status !== 'closed') return false;
    const closedMs = order.closedAtMs ?? order.openedAtMs;
    return Number.isFinite(closedMs) && getWitaDateString(closedMs) === dateStr;
  });
}

export function filterClosedOrdersByMonth(orders: PaperOrder[], monthStr: string): PaperOrder[] {
  return orders.filter((order) => {
    if (order.status !== 'closed') return false;
    const closedMs = order.closedAtMs ?? order.openedAtMs;
    return Number.isFinite(closedMs) && getWitaMonthString(closedMs) === monthStr;
  });
}

export function filterClosedOrdersByYear(orders: PaperOrder[], yearStr: string): PaperOrder[] {
  return orders.filter((order) => {
    if (order.status !== 'closed') return false;
    const closedMs = order.closedAtMs ?? order.openedAtMs;
    return Number.isFinite(closedMs) && getWitaYearString(closedMs) === yearStr;
  });
}

export interface DailyCalendarCell {
  day: number;
  dateStr: string;
  isToday: boolean;
  isFuture: boolean;
  totalPnlUsd: number;
  tradeCount: number;
  winCount: number;
  lossCount: number;
  winRatePct: number;
}

export interface MonthlyPnlCalendar {
  monthStr: string;
  year: number;
  monthIndex: number; // 0..11
  todayStr: string;
  leadingEmptyDays: number; // Monday=0..Sunday=6
  days: DailyCalendarCell[];
  monthTotalPnlUsd: number;
  monthTradeCount: number;
  monthWinCount: number;
  monthWinRatePct: number;
  greenDays: number;
  redDays: number;
}

export function shiftWitaMonthString(monthStr: string, deltaMonths: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthStr.trim());
  const baseYear = match ? Number(match[1]) : Number(getWitaYearString(Date.now()));
  const baseMonth = match ? Number(match[2]) : Number(getWitaMonthString(Date.now()).slice(5, 7));
  const d = new Date(Date.UTC(baseYear, baseMonth - 1 + deltaMonths, 1));
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + 1;
  return `${y}-${m < 10 ? `0${m}` : `${m}`}`;
}

export function buildDailyPnlCalendarMonth(
  orders: PaperOrder[],
  monthStr: string,
  nowMs = Date.now(),
): MonthlyPnlCalendar {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const todayStr = getWitaDateString(safeNow);
  const currentMonthStr = getWitaMonthString(safeNow);

  const match = /^(\d{4})-(\d{2})$/.exec(monthStr.trim());
  const year = match ? Number(match[1]) : Number(currentMonthStr.slice(0, 4));
  const monthNum = match
    ? Math.max(1, Math.min(12, Number(match[2])))
    : Number(currentMonthStr.slice(5, 7));
  const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  const normalizedMonthStr = `${year}-${pad2(monthNum)}`;

  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate();
  const firstWeekdaySun0 = new Date(Date.UTC(year, monthNum - 1, 1)).getUTCDay();
  const leadingEmptyDays = (firstWeekdaySun0 + 6) % 7;

  const byDate = new Map<
    string,
    { pnl: number; count: number; wins: number; losses: number }
  >();

  for (const order of orders) {
    if (order.status !== 'closed') continue;
    const closedMs = order.closedAtMs ?? order.openedAtMs;
    if (!Number.isFinite(closedMs) || closedMs > safeNow) continue;
    const dateStr = getWitaDateString(closedMs);
    if (!dateStr.startsWith(`${normalizedMonthStr}-`) || dateStr > todayStr) continue;
    const pnl = Number.isFinite(order.realizedPnlUsd) ? order.realizedPnlUsd : 0;
    const prev = byDate.get(dateStr) ?? { pnl: 0, count: 0, wins: 0, losses: 0 };
    prev.pnl += pnl;
    prev.count += 1;
    if (pnl > 0) prev.wins += 1;
    else if (pnl < 0) prev.losses += 1;
    byDate.set(dateStr, prev);
  }

  const days: DailyCalendarCell[] = [];
  let monthTotalPnlUsd = 0;
  let monthTradeCount = 0;
  let monthWinCount = 0;
  let greenDays = 0;
  let redDays = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${normalizedMonthStr}-${pad2(day)}`;
    const isFuture = dateStr > todayStr;
    const isToday = dateStr === todayStr;
    const bucket = isFuture ? undefined : byDate.get(dateStr);
    const totalPnlUsd = bucket ? bucket.pnl : 0;
    const tradeCount = bucket ? bucket.count : 0;
    const winCount = bucket ? bucket.wins : 0;
    const lossCount = bucket ? bucket.losses : 0;
    const winRatePct = tradeCount > 0 ? (winCount / tradeCount) * 100 : 0;

    if (!isFuture && tradeCount > 0) {
      monthTotalPnlUsd += totalPnlUsd;
      monthTradeCount += tradeCount;
      monthWinCount += winCount;
      if (totalPnlUsd > 0) greenDays += 1;
      else if (totalPnlUsd < 0) redDays += 1;
    }

    days.push({
      day,
      dateStr,
      isToday,
      isFuture,
      totalPnlUsd,
      tradeCount,
      winCount,
      lossCount,
      winRatePct,
    });
  }

  return {
    monthStr: normalizedMonthStr,
    year,
    monthIndex: monthNum - 1,
    todayStr,
    leadingEmptyDays,
    days,
    monthTotalPnlUsd,
    monthTradeCount,
    monthWinCount,
    monthWinRatePct: monthTradeCount > 0 ? (monthWinCount / monthTradeCount) * 100 : 0,
    greenDays,
    redDays,
  };
}

export function filterClosedOrdersByMonthWeek(
  orders: PaperOrder[],
  monthStr: string,
  weekNumber: 1 | 2 | 3 | 4,
  nowMs = Date.now(),
): PaperOrder[] {
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  return orders.filter((order) => {
    if (order.status !== 'closed') return false;
    const closedMs = order.closedAtMs ?? order.openedAtMs;
    if (!Number.isFinite(closedMs) || closedMs > safeNow) return false;
    const wita = new Date(closedMs + 8 * 3600 * 1000);
    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    const y = wita.getUTCFullYear();
    const m = wita.getUTCMonth() + 1;
    const d = wita.getUTCDate();
    const mStr = `${y}-${pad(m)}`;
    if (mStr !== monthStr) return false;

    if (weekNumber === 1) return d >= 1 && d <= 7;
    if (weekNumber === 2) return d >= 8 && d <= 14;
    if (weekNumber === 3) return d >= 15 && d <= 21;
    return d >= 22;
  });
}

export interface DailyProfitLossCounts {
  profitDays: number;
  lossDays: number;
  breakevenDays: number;
  activeDays: number;
}

export function computeDailyProfitLossCounts(orders: PaperOrder[]): DailyProfitLossCounts {
  const dailyTotals = new Map<string, number>();

  for (const order of orders) {
    if (order.status !== 'closed') continue;
    const closedMs = order.closedAtMs ?? order.openedAtMs;
    if (!Number.isFinite(closedMs)) continue;
    const dateStr = getWitaDateString(closedMs);
    const pnl = Number.isFinite(order.realizedPnlUsd) ? order.realizedPnlUsd : 0;
    dailyTotals.set(dateStr, (dailyTotals.get(dateStr) ?? 0) + pnl);
  }

  let profitDays = 0;
  let lossDays = 0;
  let breakevenDays = 0;

  for (const dayPnl of dailyTotals.values()) {
    if (dayPnl > 0) profitDays += 1;
    else if (dayPnl < 0) lossDays += 1;
    else breakevenDays += 1;
  }

  return {
    profitDays,
    lossDays,
    breakevenDays,
    activeDays: dailyTotals.size,
  };
}
