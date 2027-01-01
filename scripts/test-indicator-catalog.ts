import assert from 'node:assert/strict';
import { INDICATOR_CATALOG } from '../src/indicators/calculations';
import { QUANT_OVERLAY_IDS, QUANT_PANE_IDS } from '../src/indicators/quant';
import {
  INDICATOR_ALLOWED_KEYS,
  VALID_INDICATOR_IDS,
} from '../src/validation/indicatorValidation';
import { buildClassicIndicatorOutput } from '../src/vela/classicIndicators';
import {
  DEDDY_NATIVE_DUPLICATE_TYPES,
  filterUniqueNativeIndicators,
} from '../src/indicators/nativeIndicatorCatalog';

const duplicateIds = INDICATOR_CATALOG
  .map((item) => item.id)
  .filter((id, index, all) => all.indexOf(id) !== index);
assert.deepEqual(duplicateIds, [], 'indicator IDs must be unique');

const normalizedNames = INDICATOR_CATALOG.map((item) =>
  item.name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(),
);
assert.equal(
  new Set(normalizedNames).size,
  normalizedNames.length,
  'indicator names must not be duplicated',
);

assert.equal(
  new Set(VALID_INDICATOR_IDS).size,
  VALID_INDICATOR_IDS.length,
  'validation IDs must be unique',
);
assert.deepEqual(
  [...VALID_INDICATOR_IDS].sort(),
  INDICATOR_CATALOG.map((item) => item.id).sort(),
  'the validation catalogue must exactly match the display catalogue',
);

const paneOnlyIds = new Set(['squeeze_momentum', 'stochastic']);
const overlayOnlyIds = new Set([
  'trm_array',
  'bb_4smma',
  'market_structure_smc',
  'volume_profile',
  'vwap',
  'horizontal_lines',
]);

for (const item of INDICATOR_CATALOG) {
  const allowed = INDICATOR_ALLOWED_KEYS[item.id];
  assert.ok(allowed, item.id + ': missing parameter allowlist');
  for (const key of Object.keys(item.defaultParams)) {
    assert.ok(allowed.has(key), item.id + ': default parameter is not allowed: ' + key);
  }

  if (item.category === 'overlay') {
    assert.ok(
      QUANT_OVERLAY_IDS.has(item.id) || overlayOnlyIds.has(item.id),
      item.id + ': overlay has no rendering route',
    );
  } else {
    assert.ok(
      QUANT_PANE_IDS.has(item.id) || paneOnlyIds.has(item.id),
      item.id + ': pane has no rendering route',
    );
  }
}

const duplicateSamples = [
  { type: 'sma', title: 'Simple Moving Average' },
  { type: 'ema', title: 'Exponential Moving Average' },
  { type: 'vwap', title: 'Volume Weighted Average Price' },
  { type: 'vpvr', title: 'Visible Range Volume Profile' },
  { type: 'rma', title: 'Smoothed Moving Average' },
  { type: 'custom-study', title: 'Custom Study' },
  { type: 'custom-study', title: 'Custom Study Copy' },
];
const uniqueNative = filterUniqueNativeIndicators(duplicateSamples);
assert.deepEqual(
  uniqueNative.map((item) => item.type),
  ['vpvr', 'rma', 'custom-study'],
  'native duplicates must be removed while unique studies stay available',
);
assert.ok(DEDDY_NATIVE_DUPLICATE_TYPES.size >= 40, 'native duplicate coverage is unexpectedly small');

const bars = Array.from({ length: 1_000 }, (_, index) => {
  const base =
    150 +
    index * 0.035 +
    Math.sin(index / 8) * 3.5 +
    Math.cos(index / 29) * 2.1;
  const open = base + Math.sin(index / 3) * 0.55;
  const close = base + Math.cos(index / 4) * 0.65;
  const high = Math.max(open, close) + 0.35 + (index % 7) * 0.02;
  const low = Math.min(open, close) - 0.35 - (index % 5) * 0.02;
  const volume =
    100 + (index % 37) * 13 + Math.abs(Math.sin(index / 11)) * 450;

  return {
    time: (1_700_000_000 + index * 60) as import('lightweight-charts').UTCTimestamp,
    open,
    high,
    low,
    close,
    volume,
    quoteVolume: volume * close,
  };
});

const renderableCollections = [
  'series',
  'boxes',
  'lines',
  'labels',
  'backgrounds',
  'priceLines',
  'fills',
  'polylines',
] as const;

const results: Array<{
  id: string;
  primitiveCount: number;
  seriesCount: number;
  finitePoints: number;
  candleBars: number;
}> = [];

for (const item of INDICATOR_CATALOG) {
  const params =
    item.id === 'horizontal_lines'
      ? { ...item.defaultParams, hlLevels: '150,155,160' }
      : item.defaultParams;

  const output = buildClassicIndicatorOutput(item.id, bars, params, 'audit-' + item.id);
  const record = output as unknown as Record<string, unknown>;
  const collectionCounts = renderableCollections.map((key) =>
    Array.isArray(record[key]) ? (record[key] as unknown[]).length : 0,
  );
  const primitiveCount = collectionCounts.reduce((total, count) => total + count, 0);
  const series = Array.isArray(record.series)
    ? (record.series as Array<Record<string, unknown>>)
    : [];
  const finitePoints = series.reduce((total, line) => {
    const points = Array.isArray(line.points)
      ? (line.points as Array<{ value?: unknown }>)
      : [];
    return total + points.filter((point) => typeof point.value === 'number' && Number.isFinite(point.value)).length;
  }, 0);
  const candleBars = series.reduce((total, line) => {
    const candleData = Array.isArray(line.bars)
      ? (line.bars as Array<Record<string, unknown>>)
      : [];
    return (
      total +
      candleData.filter(
        (bar) =>
          typeof bar.open === 'number' &&
          Number.isFinite(bar.open) &&
          typeof bar.high === 'number' &&
          Number.isFinite(bar.high) &&
          typeof bar.low === 'number' &&
          Number.isFinite(bar.low) &&
          typeof bar.close === 'number' &&
          Number.isFinite(bar.close),
      ).length
    );
  }, 0);

  assert.ok(
    primitiveCount > 0,
    item.id + ': calculation returned no chart primitives',
  );
  assert.ok(
    finitePoints + candleBars > 0 || primitiveCount > series.length,
    item.id + ': chart primitives contain no drawable data',
  );

  const expectedPane = item.category === 'overlay' ? 'price' : 'new';
  assert.equal(
    output.paneHint,
    expectedPane,
    item.id + ': rendered in the wrong chart area',
  );

  results.push({
    id: item.id,
    primitiveCount,
    seriesCount: series.length,
    finitePoints,
    candleBars,
  });
}

console.log(
  'PASS: ' +
    results.length +
    ' unique indicators, complete render routing, valid defaults and drawable output.',
);
console.log(
  'PASS: ' +
    DEDDY_NATIVE_DUPLICATE_TYPES.size +
    ' native equivalents filtered; Vela-only studies remain available.',
);
