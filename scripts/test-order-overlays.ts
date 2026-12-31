import assert from 'node:assert/strict';
import { buildDeddyOrderOverlayOutput, type DeddyOrderLine } from '../src/vela/deddyOverlays';

const levels: DeddyOrderLine[] = [
  { price: 100, side: 'buy', kind: 'entry' },
  { price: 101, side: 'sell', kind: 'entry' },
  { price: 110, side: 'buy', kind: 'tp' },
  { price: 90, side: 'sell', kind: 'sl' },
  { price: 80, side: 'sell', kind: 'liq' },
  { price: 0, side: 'buy', kind: 'entry' },
  { price: Number.NaN, side: 'buy', kind: 'entry' },
];

const output = buildDeddyOrderOverlayOutput(levels, [{ time: 1_700_000_000 }], '1m');

assert.equal(output.series.length, 0, 'order overlays must not create extra information panels');
assert.equal(output.priceLines.length, 5, 'only valid horizontal price levels should render');
assert.deepEqual(
  output.labels.map((label) => label.text),
  ['BUY', 'SELL', 'TP', 'SL', 'LIQ'],
  'only fixed short order labels may be shown',
);
assert.ok(output.priceLines.every((line) => line.title === undefined), 'price lines must not append descriptions');
assert.equal(output.priceLines[4]?.lineStyle, 'dashed', 'cross-margin liquidation must remain dashed');

console.log('PASS: fixed order labels, horizontal levels, and no descriptive chart text');
