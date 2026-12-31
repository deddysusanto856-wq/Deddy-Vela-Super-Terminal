import type { Candle, MarketType, Timeframe } from '../types/market';
import type { PaperOrderSide } from '../types/paperTrading';
import { analyzeTrendSignal, type TrendSignal } from '../strategies/trendStrategy';

export interface StrategyBacktestSettings {
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
  initialCapital: number;
  riskPercent: number;
  leverage: number;
  commissionPercent: number;
  spreadBps: number;
  slippageBps: number;
}

export interface BacktestTrade {
  id: number;
  side: PaperOrderSide;
  entryTime: number;
  exitTime: number;
  entryIndex: number;
  exitIndex: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  takeProfit: number;
  quantity: number;
  notional: number;
  grossPnl: number;
  commissionFees: number;
  executionCosts: number;
  netPnl: number;
  netR: number;
  returnPercent: number;
  barsHeld: number;
  exitReason: 'STOP_LOSS' | 'TAKE_PROFIT' | 'END_OF_TEST';
}

export interface BacktestEquityPoint {
  time: number;
  equity: number;
  drawdownPercent: number;
}

export interface StrategyBacktestResult {
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
  firstTime: number;
  lastTime: number;
  candleCount: number;
  elapsedDays: number;
  initialCapital: number;
  finalEquity: number;
  netProfit: number;
  totalReturnPercent: number;
  benchmarkReturnPercent: number;
  totalTrades: number;
  wins: number;
  losses: number;
  winRatePercent: number;
  profitFactor: number | null;
  expectancyR: number;
  averageWin: number;
  averageLoss: number;
  averageWinR: number;
  averageLossR: number;
  grossProfit: number;
  grossLoss: number;
  commissionFees: number;
  executionCosts: number;
  maxDrawdownUsd: number;
  maxDrawdownPercent: number;
  sharpeRatio: number | null;
  sortinoRatio: number | null;
  annualizedReturnPercent: number;
  calmarRatio: number | null;
  recoveryFactor: number | null;
  averageBarsHeld: number;
  timeInMarketPercent: number;
  tradesPerDay: number;
  longTrades: number;
  shortTrades: number;
  longWinRatePercent: number;
  shortWinRatePercent: number;
  bestTrade: BacktestTrade | null;
  worstTrade: BacktestTrade | null;
  equityCurve: BacktestEquityPoint[];
  trades: BacktestTrade[];
  settings: StrategyBacktestSettings;
}

export type BacktestSignalProvider = (
  candles: readonly Candle[],
) => TrendSignal | null;

interface OpenPosition {
  side: PaperOrderSide;
  entryTime: number;
  entryIndex: number;
  entryRawPrice: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  quantity: number;
  initialRiskUsd: number;
  entryFee: number;
}

function assertSettings(settings: StrategyBacktestSettings): void {
  const checks: Array<[string, number, number, number]> = [
    ['initialCapital', settings.initialCapital, 1, 1_000_000_000],
    ['riskPercent', settings.riskPercent, 0.01, 5],
    ['leverage', settings.leverage, 1, 100],
    ['commissionPercent', settings.commissionPercent, 0, 2],
    ['spreadBps', settings.spreadBps, 0, 500],
    ['slippageBps', settings.slippageBps, 0, 500],
  ];
  for (const [name, value, min, max] of checks) {
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new Error(`Parameter ${name} harus berada pada rentang ${min} sampai ${max}.`);
    }
  }
}

function cleanCandles(input: readonly Candle[]): Candle[] {
  const sorted = [...input]
    .filter((c) =>
      c.isClosed !== false &&
      c.synthetic !== true &&
      Number.isFinite(Number(c.time)) &&
      [c.open, c.high, c.low, c.close].every(Number.isFinite) &&
      c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0 &&
      c.high >= Math.max(c.open, c.close, c.low) &&
      c.low <= Math.min(c.open, c.close, c.high),
    )
    .sort((a, b) => Number(a.time) - Number(b.time));

  const unique: Candle[] = [];
  for (const candle of sorted) {
    if (unique.length && Number(unique[unique.length - 1].time) === Number(candle.time)) {
      unique[unique.length - 1] = candle;
    } else {
      unique.push(candle);
    }
  }
  return unique;
}

function sideSign(side: PaperOrderSide): 1 | -1 {
  return side === 'LONG' ? 1 : -1;
}

function executionPrice(
  rawPrice: number,
  side: PaperOrderSide,
  isEntry: boolean,
  settings: StrategyBacktestSettings,
): number {
  const halfSpreadRate = settings.spreadBps / 20_000;
  const slippageRate = settings.slippageBps / 10_000;
  const adverseRate = halfSpreadRate + slippageRate;
  const signedRate = sideSign(side) * (isEntry ? adverseRate : -adverseRate);
  return rawPrice * (1 + signedRate);
}

function findExit(
  candle: Candle,
  position: OpenPosition,
): { rawPrice: number; reason: BacktestTrade['exitReason'] } | null {
  const long = position.side === 'LONG';
  const stopAtOpen = long ? candle.open <= position.stopLoss : candle.open >= position.stopLoss;
  const targetAtOpen = long ? candle.open >= position.takeProfit : candle.open <= position.takeProfit;

  if (stopAtOpen) return { rawPrice: candle.open, reason: 'STOP_LOSS' };
  if (targetAtOpen) return { rawPrice: candle.open, reason: 'TAKE_PROFIT' };

  const stopHit = long ? candle.low <= position.stopLoss : candle.high >= position.stopLoss;
  const targetHit = long ? candle.high >= position.takeProfit : candle.low <= position.takeProfit;

  // Conservative intrabar policy: if both barriers were touched in one OHLC bar,
  // assume the stop was reached first. OHLC data cannot reveal the true sequence.
  if (stopHit) return { rawPrice: position.stopLoss, reason: 'STOP_LOSS' };
  if (targetHit) return { rawPrice: position.takeProfit, reason: 'TAKE_PROFIT' };
  return null;
}

function round(value: number, digits = 8): number {
  return Number(value.toFixed(digits));
}

function dailyReturns(curve: BacktestEquityPoint[], initialCapital: number): number[] {
  const latestByDay = new Map<string, number>();
  for (const point of curve) {
    const day = new Date(point.time * 1000).toISOString().slice(0, 10);
    latestByDay.set(day, point.equity);
  }
  const values = [...latestByDay.values()];
  let previous = initialCapital;
  const returns: number[] = [];
  for (const value of values) {
    if (previous > 0) returns.push(value / previous - 1);
    previous = value;
  }
  return returns;
}

function ratioStats(values: number[]): { sharpe: number | null; sortino: number | null } {
  if (values.length < 2) return { sharpe: null, sortino: null };
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  const deviation = Math.sqrt(variance);
  const downside = values.filter((value) => value < 0);
  const downsideDeviation = downside.length
    ? Math.sqrt(downside.reduce((sum, value) => sum + value ** 2, 0) / values.length)
    : 0;
  const annualizer = Math.sqrt(365);
  return {
    sharpe: deviation > 0 ? (mean / deviation) * annualizer : null,
    sortino: downsideDeviation > 0 ? (mean / downsideDeviation) * annualizer : null,
  };
}

export function runStrategyBacktest(
  inputCandles: readonly Candle[],
  settings: StrategyBacktestSettings,
  signalProvider: BacktestSignalProvider = (bars) => analyzeTrendSignal(bars).signal,
): StrategyBacktestResult {
  assertSettings(settings);
  const candles = cleanCandles(inputCandles);
  const minimumHistory = 212;
  if (candles.length < minimumHistory + 2) {
    throw new Error(`Backtest membutuhkan minimal ${minimumHistory + 2} candle tertutup dan valid; data tersedia ${candles.length}.`);
  }

  let realizedEquity = settings.initialCapital;
  let position: OpenPosition | null = null;
  const trades: BacktestTrade[] = [];
  const equityCurve: BacktestEquityPoint[] = [{
    time: Number(candles[0].time),
    equity: settings.initialCapital,
    drawdownPercent: 0,
  }];
  let peakEquity = settings.initialCapital;
  let maxDrawdownUsd = 0;
  let maxDrawdownPercent = 0;

  const recordEquity = (candle: Candle) => {
    let equity = realizedEquity;
    if (position && Number(candle.time) >= position.entryTime) {
      const markExit = executionPrice(candle.close, position.side, false, settings);
      const estimatedExitFee = Math.abs(position.quantity * markExit) * settings.commissionPercent / 100;
      const unrealized = sideSign(position.side) * (markExit - position.entryPrice) * position.quantity;
      equity += unrealized - position.entryFee - estimatedExitFee;
    }
    if (!Number.isFinite(equity)) equity = realizedEquity;
    peakEquity = Math.max(peakEquity, equity);
    const drawdownUsd = Math.max(0, peakEquity - equity);
    const drawdownPercent = peakEquity > 0 ? drawdownUsd / peakEquity * 100 : 0;
    maxDrawdownUsd = Math.max(maxDrawdownUsd, drawdownUsd);
    maxDrawdownPercent = Math.max(maxDrawdownPercent, drawdownPercent);
    equityCurve.push({
      time: Number(candle.time),
      equity: round(equity, 4),
      drawdownPercent: round(drawdownPercent, 4),
    });
  };

  const closePosition = (
    rawExitPrice: number,
    exitIndex: number,
    exitReason: BacktestTrade['exitReason'],
  ) => {
    if (!position) return;
    const exitCandle = candles[exitIndex];
    const exitPrice = executionPrice(rawExitPrice, position.side, false, settings);
    const exitFee = Math.abs(position.quantity * exitPrice) * settings.commissionPercent / 100;
    const grossPnl = sideSign(position.side) * (exitPrice - position.entryPrice) * position.quantity;
    const commissionFees = position.entryFee + exitFee;
    const entryExecutionCost = Math.abs(position.entryPrice - position.entryRawPrice) * position.quantity;
    const exitExecutionCost = Math.abs(exitPrice - rawExitPrice) * position.quantity;
    const executionCosts = entryExecutionCost + exitExecutionCost;
    const netPnl = grossPnl - commissionFees;
    const entryNotional = position.entryPrice * position.quantity;
    trades.push({
      id: trades.length + 1,
      side: position.side,
      entryTime: position.entryTime,
      exitTime: Number(exitCandle.time),
      entryIndex: position.entryIndex,
      exitIndex,
      entryPrice: round(position.entryPrice, 8),
      exitPrice: round(exitPrice, 8),
      stopLoss: round(position.stopLoss, 8),
      takeProfit: round(position.takeProfit, 8),
      quantity: round(position.quantity, 8),
      notional: round(entryNotional, 4),
      grossPnl: round(grossPnl, 4),
      commissionFees: round(commissionFees, 4),
      executionCosts: round(executionCosts, 4),
      netPnl: round(netPnl, 4),
      netR: round(netPnl / Math.max(position.initialRiskUsd, 1e-8), 4),
      returnPercent: round(entryNotional > 0 ? netPnl / entryNotional * 100 : 0, 4),
      barsHeld: Math.max(1, exitIndex - position.entryIndex + 1),
      exitReason,
    });
    realizedEquity += netPnl;
    position = null;
  };

  for (let index = minimumHistory - 1; index < candles.length; index += 1) {
    const candle = candles[index];
    let exitedThisBar = false;

    if (position) {
      const exit = findExit(candle, position);
      if (exit) {
        closePosition(exit.rawPrice, index, exit.reason);
        exitedThisBar = true;
      }
    }

    // Entries are generated only after the signal candle has closed and filled
    // at the next candle open. This prevents same-close lookahead fills.
    if (!position && !exitedThisBar && index < candles.length - 1 && index >= minimumHistory - 1) {
      const signal = signalProvider(candles.slice(0, index + 1));
      if (signal) {
        const fillCandle = candles[index + 1];
        const entryRawPrice = fillCandle.open;
        const entryPrice = executionPrice(entryRawPrice, signal.side, true, settings);
        const stopDistance = Math.abs(signal.entryPrice - signal.stopLoss);
        const riskPerUnit = Math.max(stopDistance, signal.atr * 1.4, signal.entryPrice * 0.0005);
        const riskBudget = realizedEquity * settings.riskPercent / 100;
        const estimatedRoundTripCostPerUnit =
          entryPrice * (settings.spreadBps / 10_000 + 2 * settings.slippageBps / 10_000) +
          entryPrice * 2 * settings.commissionPercent / 100;
        const quantityByRisk = riskBudget / Math.max(riskPerUnit + estimatedRoundTripCostPerUnit, 1e-8);
        const quantityByMargin = realizedEquity * settings.leverage / Math.max(entryPrice, 1e-8);
        const quantity = Math.min(quantityByRisk, quantityByMargin);

        if (
          Number.isFinite(quantity) && quantity > 0 &&
          Number.isFinite(entryPrice) && entryPrice > 0 &&
          realizedEquity > 0
        ) {
          const stopLoss = entryPrice - sideSign(signal.side) * riskPerUnit;
          const takeProfit = entryPrice + sideSign(signal.side) * riskPerUnit * signal.riskReward;
          const entryFee = Math.abs(quantity * entryPrice) * settings.commissionPercent / 100;
          if (stopLoss > 0 && takeProfit > 0 && [stopLoss, takeProfit, entryFee].every(Number.isFinite)) {
            position = {
              side: signal.side,
              entryTime: Number(fillCandle.time),
              entryIndex: index + 1,
              entryRawPrice,
              entryPrice,
              stopLoss,
              takeProfit,
              quantity,
              initialRiskUsd: quantity * riskPerUnit,
              entryFee,
            };
          }
        }
      }
    }

    recordEquity(candle);
  }

  if (position) {
    closePosition(candles[candles.length - 1].close, candles.length - 1, 'END_OF_TEST');
    recordEquity(candles[candles.length - 1]);
  }

  const wins = trades.filter((trade) => trade.netPnl > 0);
  const losses = trades.filter((trade) => trade.netPnl < 0);
  const grossProfit = trades.filter((trade) => trade.grossPnl > 0)
    .reduce((sum, trade) => sum + trade.grossPnl, 0);
  const grossLoss = -trades.filter((trade) => trade.grossPnl < 0)
    .reduce((sum, trade) => sum + trade.grossPnl, 0);
  const netWinningPnl = wins.reduce((sum, trade) => sum + trade.netPnl, 0);
  const netLosingPnl = -losses.reduce((sum, trade) => sum + trade.netPnl, 0);
  const netProfit = realizedEquity - settings.initialCapital;
  const elapsedDays = Math.max(
    (Number(candles[candles.length - 1].time) - Number(candles[0].time)) / 86_400,
    1 / 24,
  );
  const average = (values: number[]) => values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : 0;
  const averageWin = average(wins.map((trade) => trade.netPnl));
  const averageLoss = average(losses.map((trade) => trade.netPnl));
  const averageWinR = average(wins.map((trade) => trade.netR));
  const averageLossR = average(losses.map((trade) => trade.netR));
  const daily = ratioStats(dailyReturns(equityCurve, settings.initialCapital));
  const annualizedReturnPercent = realizedEquity > 0
    ? (Math.pow(realizedEquity / settings.initialCapital, 365 / elapsedDays) - 1) * 100
    : -100;
  const longTrades = trades.filter((trade) => trade.side === 'LONG');
  const shortTrades = trades.filter((trade) => trade.side === 'SHORT');
  const totalBarsHeld = trades.reduce((sum, trade) => sum + trade.barsHeld, 0);
  const barsInMarket = Math.min(candles.length, totalBarsHeld);
  const bestTrade = trades.length ? trades.reduce((best, trade) => trade.netPnl > best.netPnl ? trade : best) : null;
  const worstTrade = trades.length ? trades.reduce((worst, trade) => trade.netPnl < worst.netPnl ? trade : worst) : null;

  return {
    symbol: settings.symbol,
    market: settings.market,
    timeframe: settings.timeframe,
    firstTime: Number(candles[0].time),
    lastTime: Number(candles[candles.length - 1].time),
    candleCount: candles.length,
    elapsedDays: round(elapsedDays, 4),
    initialCapital: settings.initialCapital,
    finalEquity: round(realizedEquity, 4),
    netProfit: round(netProfit, 4),
    totalReturnPercent: round(netProfit / settings.initialCapital * 100, 4),
    benchmarkReturnPercent: round((candles[candles.length - 1].close / candles[0].close - 1) * 100, 4),
    totalTrades: trades.length,
    wins: wins.length,
    losses: losses.length,
    winRatePercent: trades.length ? round(wins.length / trades.length * 100, 2) : 0,
    profitFactor: netLosingPnl > 0 ? round(netWinningPnl / netLosingPnl, 4) : null,
    expectancyR: round(average(trades.map((trade) => trade.netR)), 4),
    averageWin: round(averageWin, 4),
    averageLoss: round(averageLoss, 4),
    averageWinR: round(averageWinR, 4),
    averageLossR: round(averageLossR, 4),
    grossProfit: round(grossProfit, 4),
    grossLoss: round(grossLoss, 4),
    commissionFees: round(trades.reduce((sum, trade) => sum + trade.commissionFees, 0), 4),
    executionCosts: round(trades.reduce((sum, trade) => sum + trade.executionCosts, 0), 4),
    maxDrawdownUsd: round(maxDrawdownUsd, 4),
    maxDrawdownPercent: round(maxDrawdownPercent, 2),
    sharpeRatio: daily.sharpe === null ? null : round(daily.sharpe, 3),
    sortinoRatio: daily.sortino === null ? null : round(daily.sortino, 3),
    annualizedReturnPercent: round(annualizedReturnPercent, 2),
    calmarRatio: maxDrawdownPercent > 0 ? round(annualizedReturnPercent / maxDrawdownPercent, 3) : null,
    recoveryFactor: maxDrawdownUsd > 0 ? round(netProfit / maxDrawdownUsd, 3) : null,
    averageBarsHeld: trades.length ? round(totalBarsHeld / trades.length, 2) : 0,
    timeInMarketPercent: round(barsInMarket / candles.length * 100, 2),
    tradesPerDay: round(trades.length / elapsedDays, 2),
    longTrades: longTrades.length,
    shortTrades: shortTrades.length,
    longWinRatePercent: longTrades.length ? round(longTrades.filter((trade) => trade.netPnl > 0).length / longTrades.length * 100, 2) : 0,
    shortWinRatePercent: shortTrades.length ? round(shortTrades.filter((trade) => trade.netPnl > 0).length / shortTrades.length * 100, 2) : 0,
    bestTrade,
    worstTrade,
    equityCurve,
    trades,
    settings,
  };
}
