import assert from 'node:assert/strict';
import {
  computeCrossMarginLiquidationLevel,
  computeCrossMarginLiquidationPrice,
  createPaperOrder,
  evaluateAutoTriggers,
  getPaperAssetKey,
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

// A single cross-margin position retains the prior 90%-of-initial-margin
// reserve policy for both sides.
{
  const long = makeOrder('long-single', 'LONG');
  const short = makeOrder('short-single', 'SHORT');
  closeEnough(
    computeCrossMarginLiquidationPrice(long, [long], long.marginUsd, {}),
    long.entryPrice * (1 - 0.9 / long.leverage),
    'single LONG parity',
  );
  closeEnough(
    computeCrossMarginLiquidationPrice(short, [short], short.marginUsd, {}),
    short.entryPrice * (1 + 0.9 / short.leverage),
    'single SHORT parity',
  );
  assert.equal(long.liquidationPrice, null, 'new LONG orders must not store isolated thresholds');
  assert.equal(short.liquidationPrice, null, 'new SHORT orders must not store isolated thresholds');
}

// Legacy isolated liquidation levels must never trigger without shared wallet context.
{
  const legacy = {
    ...makeOrder('legacy-isolated', 'LONG'),
    liquidationPrice: 91,
  };
  const key = getPaperAssetKey(legacy.symbol, legacy.market, legacy.sourceId);
  const result = evaluateAutoTriggers([legacy], { [key]: 90 }, 2_000);
  assert.equal(result.triggeredClosed.length, 0, 'missing account balance must not use isolated liquidation');
  assert.equal(result.remainingOpen.length, 1);
}

// Positions on the same asset share one hypothetical price in the equation;
// two equal LONGs retain the same liquidation level as one equal-size position.
{
  const first = makeOrder('same-asset-1', 'LONG');
  const second = makeOrder('same-asset-2', 'LONG');
  closeEnough(
    computeCrossMarginLiquidationPrice(
      first,
      [first, second],
      first.marginUsd + second.marginUsd,
      {},
    ),
    first.entryPrice * (1 - 0.9 / first.leverage),
    'same-asset aggregate',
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
  assert.notEqual(neutral, null);
  assert.notEqual(profitable, null);
  assert.ok(profitable! < neutral!, 'profit on another asset should lower a LONG liquidation price');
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

console.log('PASS: side parity, cross-asset offsets, same-asset netting, hedge direction, and sequential liquidation');
