#!/usr/bin/env node
// ============================================================================
// verify-api-sync.mjs — Verifikasi sinkronisasi & stress test seluruh penyedia
// API publik Deddy Super Terminal (Binance Spot/Futures + 21 penyedia finansial
// non-Binance) melalui lapisan proxy (/api/market/* dan /api/financial/*).
//
// Konsisten dengan src/services/apiSyncTester.ts (katalog/quote/candle) namun
// berjalan murni di Node tanpa dependency — dipakai untuk:
//   - verifikasi pra-push (lokal & production)
//   - stress test (rounds x concurrency) dengan target ZERO ERROR
//
// Pemakaian:
//   node scripts/verify-api-sync.mjs [--base URL] [--mode quick|full|stress]
//        [--rounds N] [--concurrency K] [--out report] [--only id,id] [--json]
//
// Default --base = VERCEL_BASE_URL atau productionOrigin dari site.config.json. Override hanya untuk preview/local QA.
// Exit code: 0 = semua lulus (zero error), 1 = ada kegagalan, 2 = salah pakai.
// ============================================================================

import { setTimeout as sleep } from 'node:timers/promises';
import { readFileSync } from 'node:fs';

const siteConfig = JSON.parse(readFileSync(new URL('../site.config.json', import.meta.url), 'utf8'));
const BASE_DEFAULT = process.env.VERCEL_BASE_URL || new URL(siteConfig.productionOrigin).origin;

// ---------------------------------------------------------------------------
// Definisi penyedia + rute uji. Path, param & nilai sanity mengikuti rute yang
// dipakai src/services/financialAdapters.ts (hanya API publik keyless).
// expect: { path: 'a.b.0.c', gt: angka, minItems: n, minKeys: n }
// ---------------------------------------------------------------------------
const BINANCE_ROUTES = [
  { name: 'quote-spot', path: '/api/market/spot/api/v3/ticker/24hr?symbol=BTCUSDT', expect: { path: 'lastPrice', gt: 0 } },
  { name: 'klines-spot', path: '/api/market/spot/api/v3/klines?symbol=BTCUSDT&interval=1h&limit=10', expect: { minItems: 1 } },
  { name: 'quote-futures', path: '/api/market/futures/fapi/v1/ticker/24hr?symbol=BTCUSDT', expect: { path: 'lastPrice', gt: 0 } },
  { name: 'klines-futures', path: '/api/market/futures/fapi/v1/klines?symbol=BTCUSDT&interval=1h&limit=10', expect: { minItems: 1 } },
];

const iso = (d) => d.toISOString();
const day = (n) => new Date(Date.now() - n * 86_400_000);
// Pool Uniswap v3 WETH/USDC 0.05% — sama dengan instrumen di financialSources.ts
const GECKO_POOL = '0x88e6a0c2ddd26feeb64f039a2c41296fcb3f5640';

const PROVIDERS = [
  { id: 'binance', label: 'Binance (Spot + Futures)', routes: BINANCE_ROUTES },

  { id: 'okx', label: 'OKX', routes: [
    { name: 'quote', path: '/api/financial/okx/market/ticker?instId=BTC-USDT', expect: { path: 'data.0.last', gt: 0 } },
    { name: 'candles', path: '/api/financial/okx/market/candles?instId=BTC-USDT&bar=1H&limit=10', expect: { path: 'data', minItems: 1 } },
  ] },
  { id: 'bybit', label: 'Bybit', routes: [
    { name: 'quote', path: '/api/financial/bybit/market/tickers?category=spot&symbol=BTCUSDT', expect: { path: 'result.list.0.lastPrice', gt: 0 } },
    { name: 'candles', path: '/api/financial/bybit/market/kline?category=spot&symbol=BTCUSDT&interval=60&limit=10', expect: { path: 'result.list.0', minItems: 1 } },
  ] },
  { id: 'kraken', label: 'Kraken', routes: [
    { name: 'quote', path: '/api/financial/kraken/Ticker?pair=XBTUSD', expect: { minKeys: 1 } },
    { name: 'candles', path: '/api/financial/kraken/OHLC?pair=XBTUSD&interval=60', expect: { minKeys: 1 } },
  ] },
  { id: 'coinbase', label: 'Coinbase Exchange', routes: [
    { name: 'quote', path: '/api/financial/coinbase/products/BTC-USD/ticker', expect: { path: 'price', gt: 0 } },
    { name: 'candles', path: `/api/financial/coinbase/products/BTC-USD/candles?granularity=3600&start=${iso(day(1))}&end=${iso(new Date())}`, expect: { minItems: 1 } },
  ] },
  { id: 'gate', label: 'Gate', routes: [
    { name: 'quote', path: '/api/financial/gate/spot/tickers?currency_pair=BTC_USDT', expect: { minItems: 1 } },
    { name: 'candles', path: '/api/financial/gate/spot/candlesticks?currency_pair=BTC_USDT&interval=1h&limit=10', expect: { minItems: 1 } },
  ] },
  { id: 'bitfinex', label: 'Bitfinex', routes: [
    { name: 'quote', path: '/api/financial/bitfinex/tickers?symbols=tBTCUSD', expect: { minItems: 1 } },
    { name: 'candles', path: '/api/financial/bitfinex/candles/trade:1h:tBTCUSD/hist?limit=10&sort=-1', expect: { minItems: 1 } },
  ] },
  { id: 'bitget', label: 'Bitget', routes: [
    { name: 'quote', path: '/api/financial/bitget/api/v2/spot/market/tickers?symbol=BTCUSDT', expect: { path: 'data.0' } },
    { name: 'candles', path: '/api/financial/bitget/api/v2/spot/market/candles?symbol=BTCUSDT&granularity=1h&limit=10', expect: { path: 'data.0' } },
  ] },
  { id: 'kucoin', label: 'KuCoin', routes: [
    { name: 'quote', path: '/api/financial/kucoin/api/v1/market/stats?symbol=BTC-USDT', expect: { path: 'data.last', gt: 0 } },
    { name: 'candles', path: '/api/financial/kucoin/api/v1/market/candles?type=1hour&symbol=BTC-USDT', expect: { path: 'data.0' } },
  ] },
  { id: 'mexc', label: 'MEXC', routes: [
    { name: 'quote', path: '/api/financial/mexc/ticker/24hr?symbol=BTCUSDT', expect: { path: 'lastPrice', gt: 0 } },
    { name: 'candles', path: '/api/financial/mexc/klines?symbol=BTCUSDT&interval=60m&limit=10', expect: { minItems: 1 } },
  ] },
  { id: 'poloniex', label: 'Poloniex', routes: [
    { name: 'quote', path: '/api/financial/poloniex/markets/BTC_USDT/price', expect: { path: 'price', gt: 0 } },
    { name: 'candles', path: '/api/financial/poloniex/markets/BTC_USDT/candles?interval=HOUR_1&limit=10', expect: { minItems: 1 } },
  ] },
  { id: 'cryptocom', label: 'Crypto.com', routes: [
    { name: 'quote', path: '/api/financial/cryptocom/public/get-tickers?instrument_name=BTC_USDT', expect: { path: 'result.data.0' } },
    { name: 'candles', path: '/api/financial/cryptocom/public/get-candlestick?instrument_name=BTC_USDT&timeframe=1h&count=10', expect: { path: 'result.data.0' } },
  ] },
  { id: 'biquote', label: 'biquote (FX/CFD)', routes: [
    { name: 'quote', path: '/api/financial/biquote/EURUSD', expect: { minKeys: 1 } },
    { name: 'candles', path: '/api/financial/biquote/EURUSD/ohlc?interval=1h&limit=10', expect: { minKeys: 1 } },
  ] },
  { id: 'yahoo', label: 'Yahoo Finance', routes: [
    { name: 'quote', path: '/api/financial/yahoo/v8/finance/chart/BTC-USD?range=1d&interval=5m&includePrePost=false', expect: { path: 'chart.result.0.meta.regularMarketPrice', gt: 0 } },
    { name: 'candles', path: '/api/financial/yahoo/v8/finance/chart/BTC-USD?range=5d&interval=1h&includePrePost=false', expect: { path: 'chart.result.0.indicators.quote.0.close', minItems: 1 } },
  ] },
  { id: 'geckoterminal', label: 'GeckoTerminal', strict: true, routes: [
    { name: 'quote', path: `/api/financial/geckoterminal/networks/eth/pools/${GECKO_POOL}`, expect: { path: 'data.attributes' } },
    { name: 'candles', path: `/api/financial/geckoterminal/networks/eth/pools/${GECKO_POOL}/ohlcv/hour?aggregate=1&limit=5`, expect: { path: 'data.attributes.ohlcv_list', minItems: 1 } },
  ] },
  { id: 'dexpaprika', label: 'DexPaprika', routes: [
    { name: 'quote', path: `/api/financial/dexpaprika/networks/ethereum/pools/${GECKO_POOL}`, expect: { minKeys: 1 } },
    { name: 'candles', path: `/api/financial/dexpaprika/networks/ethereum/pools/${GECKO_POOL}/ohlcv?start=-24h&interval=1h&limit=5`, expect: { minItems: 1 } },
  ] },
  { id: 'coinpaprika', label: 'CoinPaprika', routes: [
    { name: 'quote', path: '/api/financial/coinpaprika/tickers/btc-bitcoin', expect: { path: 'quotes.USD.price', gt: 0 } },
    { name: 'candles', path: `/api/financial/coinpaprika/tickers/btc-bitcoin/historical?start=${iso(day(30)).slice(0, 10)}&interval=1d`, expect: { minItems: 1 } },
  ] },
  { id: 'coingecko', label: 'CoinGecko', routes: [
    { name: 'quote', path: '/api/financial/coingecko/simple/price?ids=bitcoin&vs_currencies=usd', expect: { path: 'bitcoin.usd', gt: 0 } },
    { name: 'candles', path: '/api/financial/coingecko/coins/bitcoin/market_chart?vs_currency=usd&days=1&interval=daily', expect: { path: 'prices.0', minItems: 1 } },
  ] },
  { id: 'frankfurter', label: 'Frankfurter/ECB', routes: [
    { name: 'quote', path: '/api/financial/frankfurter/latest?base=USD&symbols=EUR', expect: { path: 'rates.EUR', gt: 0 } },
    { name: 'candles', path: '/api/financial/frankfurter/2026-01-01..?base=USD&symbols=EUR', expect: { path: 'rates', minKeys: 1 } },
  ] },
  { id: 'bankofcanada', label: 'Bank of Canada', routes: [
    { name: 'quote', path: '/api/financial/bankofcanada/observations/FXUSDCAD/json?recent=1', expect: { path: 'observations.0.FXUSDCAD.v', gt: 0 } },
    { name: 'candles', path: '/api/financial/bankofcanada/observations/FXUSDCAD/json?recent=10', expect: { path: 'observations', minItems: 1 } },
  ] },
  { id: 'worldbank', label: 'World Bank', routes: [
    { name: 'quote', path: '/api/financial/worldbank/country/US/indicator/NY.GDP.MKTP.CD?format=json&per_page=5', expect: { minItems: 2 } },
    { name: 'candles', path: '/api/financial/worldbank/country/WLD/indicator/SP.POP.TOTL?format=json&per_page=5', expect: { minItems: 2 } },
  ] },
  { id: 'fawaz', label: 'fawazahmed0 FX', routes: [
    { name: 'quote', path: '/api/financial/fawaz/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json', expect: { path: 'usd.eur', gt: 0 } },
    { name: 'candles', path: `/api/financial/fawaz/npm/@fawazahmed0/currency-api@${iso(day(3)).slice(0, 10)}/v1/currencies/usd.json`, expect: { path: 'usd', minKeys: 1 } },
  ] },
];

// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
function argValue(flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}
const BASE = (argValue('--base') ?? BASE_DEFAULT).replace(/\/$/, '');
const MODE = argValue('--mode') ?? 'full';
const ONLY = (argValue('--only') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const OUT = argValue('--out');
const JSON_OUT = args.includes('--json');
const ROUNDS = Number(argValue('--rounds') ?? (MODE === 'stress' ? 6 : MODE === 'quick' ? 1 : 3));
const CONCURRENCY = Number(argValue('--concurrency') ?? (MODE === 'stress' ? 8 : 4));
const RETRY = MODE === 'quick' ? 1 : 3;
const TIMEOUT_MS = 30_000;

if (!/^https?:\/\/.+/.test(BASE)) {
  console.error('ERROR: --base harus URL lengkap (https://...)');
  process.exit(2);
}

// Registry parity: every configured source must have a corresponding live probe.
const registrySource = readFileSync(new URL('../src/services/financialSources.ts', import.meta.url), 'utf8');
const registryIds = [...registrySource.matchAll(/\bid: '([^']+)'/g)].map((m) => m[1]);
const probeIds = PROVIDERS.map((p) => p.id);
const missingProbes = registryIds.filter((id) => !probeIds.includes(id));
const orphanProbes = probeIds.filter((id) => !registryIds.includes(id));
if (missingProbes.length || orphanProbes.length) {
  console.error('ERROR: registry/API probe tidak sinkron.');
  if (missingProbes.length) console.error(`Provider tanpa probe: ${missingProbes.join(', ')}`);
  if (orphanProbes.length) console.error(`Probe tanpa provider registry: ${orphanProbes.join(', ')}`);
  process.exit(2);
}
console.log(`Registry parity: ${registryIds.length}/${registryIds.length} provider memiliki probe.`);

const targets = PROVIDERS.filter((p) => (ONLY.length ? ONLY.includes(p.id) : true));
if (ONLY.length) {
  const unknown = ONLY.filter((id) => !PROVIDERS.some((p) => p.id === id));
  if (unknown.length) { console.error(`ERROR: penyedia tidak dikenal: ${unknown.join(', ')}`); process.exit(2); }
}

function getPath(obj, dotPath) {
  if (!dotPath) return undefined;
  return dotPath.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

function checkExpect(json, expect) {
  if (!expect) return { ok: true };
  if (expect.path !== undefined) {
    const v = getPath(json, expect.path);
    if (v === undefined || v === null || v === '') return { ok: false, why: `expect.path "${expect.path}" kosong` };
    if (expect.gt !== undefined && !(Number(v) > expect.gt)) return { ok: false, why: `expect "${expect.path}"=${v} <= ${expect.gt}` };
  }
  if (expect.minItems !== undefined) {
    const target = expect.path ? getPath(json, expect.path) : json;
    if (!Array.isArray(target) || target.length < expect.minItems) {
      return { ok: false, why: `array (minItems ${expect.minItems}) tidak terpenuhi` };
    }
  }
  if (expect.minKeys !== undefined) {
    const target = expect.path ? getPath(json, expect.path) : json;
    const keys = target && typeof target === 'object' && !Array.isArray(target) ? Object.keys(target).length : 0;
    if (keys < expect.minKeys) return { ok: false, why: `objek < ${expect.minKeys} key` };
  }
  return { ok: true };
}

async function fetchRoute(route) {
  const controller = new AbortController();
  const t0 = Date.now();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}${route.path}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'DeddyST-ApiSyncVerifier/1.0' },
      signal: controller.signal,
      redirect: 'error',
    });
    const latencyMs = Date.now() - t0;
    if (res.status !== 200) {
      const body = (await res.text().catch(() => '')).slice(0, 160);
      return { ok: false, latencyMs, error: `HTTP ${res.status} ${body}` };
    }
    const ct = res.headers.get('content-type') ?? '';
    if (!ct.includes('json')) {
      return { ok: false, latencyMs, error: `Content-Type bukan JSON (${ct})` };
    }
    let json;
    try { json = JSON.parse(await res.text()); } catch { return { ok: false, latencyMs, error: 'Body bukan JSON valid' }; }
    const verdict = checkExpect(json, route.expect);
    if (!verdict.ok) return { ok: false, latencyMs, error: verdict.why };
    return { ok: true, latencyMs };
  } catch (err) {
    return { ok: false, latencyMs: Date.now() - t0, error: err?.name === 'AbortError' ? `TIMEOUT >${TIMEOUT_MS}ms` : String(err?.message ?? err) };
  } finally {
    clearTimeout(timer);
  }
}

async function runRouteWithRetry(provider, route) {
  const attempts = [];
  for (let i = 1; i <= RETRY; i++) {
    const r = await fetchRoute(route);
    attempts.push(r);
    if (r.ok) break;
    if (i < RETRY) await sleep(1_500 * i);
  }
  const ok = attempts.at(-1).ok;
  return { provider: provider.id, route: route.name, path: route.path, ok, attempts, error: ok ? undefined : attempts.at(-1).error };
}

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

// Jalankan: provider biasa paralel (batch CONCURRENCY), provider strict sequential.
const t0 = Date.now();
const results = [];
const normal = targets.filter((p) => !p.strict);
const strict = targets.filter((p) => p.strict);

async function runProvider(provider) {
  const perRoute = [];
  for (const route of provider.routes) perRoute.push(await runRouteWithRetry(provider, route));
  return perRoute;
}

for (let round = 1; round <= ROUNDS; round++) {
  console.log(`\n== Round ${round}/${ROUNDS} (concurrency ${CONCURRENCY}) ==`);
  for (let i = 0; i < normal.length; i += CONCURRENCY) {
    const batch = normal.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(batch.map(runProvider));
    for (const s of settled) if (s.status === 'fulfilled') results.push(...s.value);
  }
  for (const p of strict) results.push(...await runProvider(p));
}

const durationMs = Date.now() - t0;

// ---------------------------------------------------------------------------
// Ringkasan
// ---------------------------------------------------------------------------
const byProvider = new Map();
for (const r of results) {
  const agg = byProvider.get(r.provider) ?? { calls: 0, ok: 0, fails: [], latencies: [] };
  agg.calls += 1;
  if (r.ok) { agg.ok += 1; agg.latencies.push(...r.attempts.filter((a) => a.ok).map((a) => a.latencyMs)); }
  else agg.fails.push(r);
  byProvider.set(r.provider, agg);
}

const lines = [];
const jsonReport = { base: BASE, mode: MODE, rounds: ROUNDS, concurrency: CONCURRENCY, durationMs, startedAt: new Date(t0).toISOString(), providers: {} };

console.log('\n================= HASIL VERIFY API SYNC =================');
console.log(`Base: ${BASE}   Mode: ${MODE}   Rounds: ${ROUNDS}   Concurrency: ${CONCURRENCY}`);
let totalCalls = 0, totalOk = 0;
for (const p of targets) {
  const agg = byProvider.get(p.id) ?? { calls: 0, ok: 0, fails: [], latencies: [] };
  const lat = agg.latencies.sort((a, b) => a - b);
  const status = agg.calls > 0 && agg.ok === agg.calls ? 'PASS' : 'FAIL';
  totalCalls += agg.calls; totalOk += agg.ok;
  const line = `${status}  ${p.id.padEnd(14)} ${agg.ok}/${agg.calls}  p50=${percentile(lat, 50)}ms p95=${percentile(lat, 95)}ms${agg.fails.length ? `  GAGAL: ${[...new Set(agg.fails.map((f) => `${f.route}: ${f.error}`))].join(' | ')}` : ''}`;
  console.log(line);
  lines.push(line);
  jsonReport.providers[p.id] = {
    status, ok: agg.ok, calls: agg.calls,
    p50Ms: percentile(lat, 50), p95Ms: percentile(lat, 95),
    fails: agg.fails.map((f) => ({ route: f.route, path: f.path, error: f.error })),
  };
}
console.log('=========================================================');
const passRate = totalCalls ? ((totalOk / totalCalls) * 100).toFixed(2) : '0';
const summary = `TOTAL: ${totalOk}/${totalCalls} lulus (${passRate}%) dalam ${(durationMs / 1000).toFixed(1)}s — ${totalOk === totalCalls ? 'ZERO ERROR ✓' : 'ADA KEGAGALAN ✗'}`;
console.log(summary);
lines.push(summary);
jsonReport.summary = { totalCalls, totalOk, passRate: Number(passRate), zeroError: totalOk === totalCalls, durationMs };

if (OUT) {
  const fs = await import('node:fs');
  fs.writeFileSync(`${OUT}.json`, JSON.stringify(jsonReport, null, 2));
  fs.writeFileSync(`${OUT}.md`, `# Verify API Sync — ${BASE}\n\nMode: ${MODE} · Rounds: ${ROUNDS} · Concurrency: ${CONCURRENCY}\n\n\`\`\`\n${lines.join('\n')}\n\`\`\`\n`);
  console.log(`Laporan tersimpan: ${OUT}.json & ${OUT}.md`);
} else if (JSON_OUT) {
  console.log(JSON.stringify(jsonReport, null, 2));
}

process.exit(totalOk === totalCalls ? 0 : 1);
