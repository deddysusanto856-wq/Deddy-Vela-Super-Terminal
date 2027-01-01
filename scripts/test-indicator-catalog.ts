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

for (const ite¶»§q«^