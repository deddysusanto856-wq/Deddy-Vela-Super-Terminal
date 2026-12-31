import assert from 'node:assert/strict';
import type { Candle } from '../src/types/market';
import { runStrategyBacktest } from '../src/services/strategyBacktest';

function makeBars(fillLow: number, fillHigh: number): Candle[] {
  return Array.from({ length: 214 }, (_, index) => {
    const price = index === 212 ? 100 : 100 + index * 0.001;
    return {
      time: index as Candle['time'],
      open: price,
      high: index === 212 ? fillHigh : price + 0.1,
      low: index === 212 ? fillLow : price - 0.1,
      close: index === 212 ? 101 : price,
      volume: 1,
      quoteVolume: 100,
      isClosed: true,
    };
  });
}

const settings = {
  symbol: 'BTCUSDT',
  market: 'spot' as const,
  timeframe: '1m' as const,
  initialCapital: 10_000,
  riskPercent: 1,
  leverage: 20,
  commissionPercent: 0,
  spreadBps: 0,
  slippageBps: 0,
};

const signalProvider = (bars: readonly Candle[]) => bars.length === 212
  ? {
      side: 'LONG' as const,
      kind: 'trend-follow' as const,
      trend: 'bullish' as const,
      timestamp: Number(bars[bars.length - 1].time),
      entryPrice: 100,
      stopLoss: 98.6,
      takeProfit: 102.8,
      atr: 1,
      rsi: 60,
      adx: 25,
      riskReward: 2,
      reason: 'fixture',
    }
  : null;

const stopFirst = runStrategyBacktest(makeBars(98, 103), settings, signalProvider);
assert.equal(stopFirst.totalTrades, 1);
assert.equal(stopFirst.trades[0].exitReason, 'STOP_LOSS', 'same-candle SL/TP touch must use conservative stop-first policy');
assert.equal(stopFirst.trades[0].entryIndex, 212, 'signal on candle 211 must enter on the next candle open');
assert.ok(Math.abs(stopFirst.trades[0].netR + 1) < 0.001, 'stop loss should be approximately -1R before costs');
assert.equal(stopFirst.initialCapital, 10_000);
assert.ok(stopFirst.equityCurve.every((point) => Number.isFinite(point.equity)));

const takeProfit = runStrategyBacktest(makeBars(99.5, 103), settings, signalProvider);
assert.equal(takeProfit.totalTrades, 1);
assert.equal(takeProfit.trades[0].exitReason, 'TAKE_PROFIT');
assert.ok(Math.abs(takeProfit.trades[0].netR - 2) < 0.001, 'take profit should be approximately +2R before costs');

const withCosts = runStrategyBacktest(makeBars(99.5, 103), {
  ...settings,
  commissionPercent: 0.05,
  spreadBps: 2,
  slippageBps: 1,
}, signalProvider);
assert.ok(withCosts.commissionFees > 0);
assert.ok(withCosts.executionCosts > 0);
assert.ok(withCosts.trades[0].netPnl < takeProfit.trades[0].netPnl, 'transaction costs must reduce net P&L');

const noSignals = runStrategyBacktest(makeBars(99.5, 103), settings, () => null);
assert.equal(noSignals.totalTrades, 0);
assert.equal(noSignals.finalEquity, settings.initialCapital);
assert.equal(noSignals.profitFactor, null);
assert.equal(noSignals.winRatePercent, 0);

assert.throws(
  () => runStrategyBacktest(makeBars(99.5, 103).slice(0, 100), settings),
  /minimal 214 candle/,
);
assert.throws(
  () => runStrategyBacktest(makeBars(99.5, 103), { ...settings, riskPercent: 8 }),
  /riskPercent/,
);

console.log('Strategy backtest execution and statistics tests passed.');
