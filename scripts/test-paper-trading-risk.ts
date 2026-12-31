import assert from 'node:assert/strict';
import {
  computeCrossMarginLiquidationLevel,
  computeCrossMarginLiquidationPrice,
  createPaperOrder,
  evaluateAutoTriggers,
  getPaperAssetKey,
  getPaperMaintenanceMarginRate,
} from '../src/services/paperTradingEngine';

const makeOrder = (
  orderId: string,
  side: 'LONG' | 'SHORT',
  symbol = 'BTCUSDT',
  leverage = 10,
) =>
  createPaperOrder({
    orderId,
    symbol,
    market: 'spot',
    side,
    lots: 1,
    leverage,
    entryPrice: 100,
    nowMs: 1_000,
  });

const closeEnough = (actual: number | null, expected: number, label: string) => {
  if (actual === null) throw new Error(label + ': price must be calculable');
  assert.ok(Math.abs(actual - expected) < 1e-8, label + ': expected ' + expected + ', got ' + actual);
};

// Maintenance is calculated once from leverage and shared account policy.
{
  assert.equal(getPaperMaintenanceMarginRate(10), 0.01);
  assert.equal(getPaperMaintenanceMarginRate(1), 0.1);
  assert.equal(getPaperMaintenanceMarginRate(0), null);

  const long = makeOrder('long-single', 'LONG');
  const short = makeOrder('short-single', 'SHORT');
  const rate = getPaperMaintenanceMarginRate(long.leverage)!;
  closeEnough(
    computeCrossMarginLiquidationPrice(long, [long], long.marginUsd, {}),
    long.entryPrice * (1 - 1 / long.leverage) / (1 - rate),
    'single LONG cross-margin threshold',
  );
  closeEnough(
    computeCrossMarginLiquidationPrice(short, [short], short.marginUsd, {}),
    short.entryPrice * (1 + 1 / short.leverage) / (1 + rate),
    'single SHORT cross-margin threshold',
  );
  assert.equal(long.liquidationPrice, null, 'new LONG orders must not store per-position thresholds');
  assert.equal(short.liquidationPrice, null, 'new SHORT orders must not store per-position thresholds');

  const underwaterBalance = computeCrossMarginLiquidationPrice(long, [long], -1, {});
  assert.notEqual(underwaterBalance, null, 'an interim negative wallet balance must remain calculable during batch settlement');
}

// If the portfolio is already beyond the cross-margin threshold, a gap is
// filled at the current market mark, never at a stale favorable threshold.
{
  const long = makeOrder('gap-liquidation', 'LONG');
  const key = getPaperAssetKey(long.symbol, long.market, long.sourceId);
  const result = evaluateAutoTriggers(
    [long],
    { [key]: 90 },
    2_000,
    undefined,
    undefined,
    -1,
  );
  assert.equal(result.triggeredClosed.length, 1);
  assert.equal(result.triggeredClosed[0].closeReason, 'LIQ');
  assert.equal(result.triggeredClosed[0].exitPrice, 90, 'gap liquidation must settle at the current market mark');
}
 
// Legacy isolated liquidation levels must never trigger without shared wallet context.
{
  const legacy = {
    ...makeOrder('legacy-isolated', 'LONG'),
    liquidationPrice: 91,
  };
  const key = getPaperAssetKey(legacy.symbol, legacy.market, legacy.sourceId);
  const result = evaluateAutoTriggers([legacy], { [key]: 90 }, 2_000);
  assert.equal(result.triggeredClosed.length, 0, 'missing account balance must not use per-position liquidation');
  assert.equal(result.remainingOpen.length, 1);

  const withSharedEquity = evaluateAutoTriggers(
    [legacy],
    { [key]: 90 },
    2_000,
    undefined,
    undefined,
    1_000,
  );
  assert.equal(withSharedEquity.triggeredClosed.length, 0, 'legacy stored thresholds must be ignored when cross equity is healthy');
  assert.equal(withSharedEquity.remainingOpen.length, 1);
}

// Positions sharing an asset are netted against one hypothetical price.
{
  const first = makeOrder('same-asset-1', 'LONG');
  const second = makeOrder('same-asset-2', 'LONG');
  const rate = getPaperMaintenanceMarginRate(first.leverage)!;
  const expected = first.entryPrice * (1 - 1 / first.leverage) / (1 - rate);
  closeEnough(
    computeCrossMarginLiquidationPrice(
      first,
      [first, second],
      first.marginUsd + second.marginUsd,
      {},
    ),
    expected,
    'same-asset aggregate',
  );
  assert.equal(
    computeCrossMarginLiquidationPrice(
      first,
      [first, second, second],
      first.marginUsd + second.marginUsd,
      {},
    ),
    null,
    'duplicate position IDs must fail closed rather than undercount shared exposure',
  );
}

// Profit on a different open asset increases account equity and moves a LONG
// liquidation level farther away from market price.
{
  const target = makeOrder('target-btc', 'LONG', 'BTCUSDT', 10);
  const other = makeOrder('other-eth', 'LONG', 'ETHUSDT', 2);
  const cashBalance = target.marginUsd + other.marginUsd;
  const ethKey = getPaperAssetKey(other.symbol, other.market, other.sourceId);
  const neutral = computeCrossMarginLiquidationPrice(target, [target, other], cashBalance, {
    [ethKey]: other.entryPrice,
  });
  const profitable = computeCrossMarginLiquidationPrice(target, [target, other], cashBalance, {
    [ethKey]: 110,
  });
  const losing = computeCrossMarginLiquidationPrice(target, [target, other], cashBalance, {
    [ethKey]: 90,
  });
  assert.notEqual(neutral, null);
  assert.notEqual(profitable, null);
  assert.notEqual(losing, null);
  assert.ok(profitable! < neutral!, 'profit on another asset should lower a LONG liquidation price');
  assert.ok(losing! > neutral!, 'loss on another asset should raise a LONG liquidation price');
  assert.equal(
    computeCrossMarginLiquidationPrice(target, [target, other], cashBalance, {}),
    null,
    'missing mark data on another open asset must fail closed',
  );
}

// A perfectly hedged same-asset portfolio has no directional PnL delta;
// its maintenance exposure rises with price, so the threshold is ABOVE market.
// It must not liquidate a LONG simply because the level is above the current mark.
{
  const long = makeOrder('hedge-long', 'LONG');
  const short = makeOrder('hedge-short', 'SHORT');
  const key = getPaperAssetKey(long.symbol, long.market, long.sourceId);
  const balance = long.marginUsd + short.marginUsd;
  const level = computeCrossMarginLiquidationLevel(long, [long, short], balance, {});
  assert.notEqual(level, null);
  assert.equal(level!.direction, 'above');
  assert.ok(level!.price > 100);

  const safe = evaluateAutoTriggers(
    [long, short],
    { [key]: 100 },
    3_000,
    undefined,
    undefined,
    balance,
  );
  assert.equal(safe.triggeredClosed.length, 0, 'a neutral hedge must remain open at entry price');
  assert.equal(safe.remainingOpen.length, 2);
}

// When the first of two same-asset positions liquidates, its realized loss is
// applied before the second threshold is recomputed. At 90.5, only the first
// position should be liquidated; the second threshold moves to 90.0.
{
  const first = makeOrder('sequential-1', 'LONG');
  const second = makeOrder('sequential-2', 'LONG');
  const key = getPaperAssetKey(first.symbol, first.market, first.sourceId);
  const result = evaluateAutoTriggers(
    [first, second],
    { [key]: 90.5 },
    2_000,
    undefined,
    undefined,
    first.marginUsd + second.marginUsd,
  );
  assert.equal(result.triggeredClosed.length, 1, 'only one position should liquidate after equity is recomputed');
  assert.equal(result.triggeredClosed[0].orderId, first.orderId);
  assert.equal(result.triggeredClosed[0].closeReason, 'LIQ');
  assert.equal(result.remainingOpen.length, 1);
  assert.equal(result.remainingOpen[0].orderId, second.orderId);
}

console.log('PASS: cross-margin reserve, shared equity offsets, mark validation, asset netting, hedge direction, and sequential settlement');
