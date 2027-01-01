/**
 * Native Vela studies that duplicate a complete study already provided by the
 * terminal's canonical Deddy catalogue. These stay registered in Vela for
 * compatibility with saved charts, but are omitted from the add-library list.
 */
export const DEDDY_NATIVE_DUPLICATE_TYPES: ReadonlySet<string> = new Set([
  'sma',
  'ema',
  'bollinger-bands',
  'percent-b',
  'keltner-channels',
  'donchian-channels',
  'ma-envelope',
  'chandelier-exit',
  'supertrend',
  'parabolic-sar',
  'ichimoku-cloud',
  'pivot-points',
  'vwap',
  'rsi',
  'stochastic',
  'stochastic-rsi',
  'macd',
  'awesome-oscillator',
  'commodity-channel-index',
  'williams-percent-r',
  'chande-momentum-oscillator',
  'rate-of-change',
  'ultimate-oscillator',
  'true-strength-index',
  'schaff-trend-cycle',
  'know-sure-thing',
  'coppock-curve',
  'detrended-price-oscillator',
  'momentum',
  'aroon',
  'vortex-indicator',
  'average-directional-index',
  'average-true-range',
  'historical-volatility',
  'standard-deviation',
  'ulcer-index',
  'choppiness-index',
  'on-balance-volume',
  'accumulation-distribution',
  'chaikin-money-flow',
  'chaikin-oscillator',
  'ease-of-movement',
  'force-index',
  'money-flow-index',
  'price-volume-trend',
  'pvo',
  'relative-vigor-index',
  'fisher-transform',
  'trix',
]);

function normalizeTitle(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .tr¶»§q«^