import assert from 'node:assert/strict';
import { resolveBinanceProxyRequest } from '../server/binance-proxy-core.mjs';

const validSpotListing = resolveBinanceProxyRequest(
  'https://terminal.invalid/api/market/spot/api/v3/exchangeInfo?symbolStatus=TRADING&showPermissionSets=false',
);
assert.equal(validSpotListing.ok, true, 'Vela spot symbol listing parameters must be accepted');

const validSpotSymbol = resolveBinanceProxyRequest(
  'https://terminal.invalid/api/market/spot/api/v3/exchangeInfo?symbol=BTCUSDT',
);
assert.equal(validSpotSymbol.ok, true, 'Single-symbol spot lookup must remain accepted');

const validFuturesListing = resolveBinanceProxyRequest(
  'https://terminal.invalid/api/market/futures/fapi/v1/exchangeInfo',
);
assert.equal(validFuturesListing.ok, true, 'Futures exchangeInfo must remain accepted');

const invalidStatus = resolveBinanceProxyRequest(
  'https://terminal.invalid/api/market/spot/api/v3/exchangeInfo?symbolStatus=HALT',
);
assert.equal(invalidStatus.ok, false, 'Only TRADING is allowed for symbolStatus');

const invalidPermissionFlag = resolveBinanceProxyRequest(
  'https://terminal.invalid/api/market/spot/api/v3/exchangeInfo?showPermissionSets=maybe',
);
assert.equal(invalidPermissionFlag.ok, false, 'showPermissionSets must be a boolean string');

const wrongMarket = resolveBinanceProxyRequest(
  'https://terminal.invalid/api/market/futures/fapi/v1/exchangeInfo?symbolStatus=TRADING',
);
assert.equal(wrongMarket.ok, false, 'Spot-only symbol filters must be rejected on futures');

const unsupported = resolveBinanceProxyRequest(
  'https://terminal.invalid/api/market/spot/api/v3/exchangeInfo?arbitrary=1',
);
assert.equal(unsupported.ok, false, 'Unlisted query parameters must remain rejected');

const duplicate = resolveBinanceProxyRequest(
  'https://terminal.invalid/api/market/spot/api/v3/exchangeInfo?symbol=BTCUSDT&symbol=ETHUSDT',
);
assert.equal(duplicate.ok, false, 'Duplicate query keys must remain rejected');

console.log('PASS: Vela spot symbol listing, spot/futures lookups, strict parameter values, market scoping, and query allowlist');
