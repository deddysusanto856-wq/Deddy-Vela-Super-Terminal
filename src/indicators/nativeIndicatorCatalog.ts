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
    .trim();
}

/**
 * Keep one add-entry per actual study. Deddy equivalents are hidden from the
 * native list; Vela-only studies such as VPVR, RMA, ZLEMA, VIDYA and correlation
 * studies remain available.
 */
export function filterUniqueNativeIndicators<T extends { type: string; title: string }>(
  entries: readonly T[],
): T[] {
  const seenTypes = new Set<string>();
  const seenTitles = new Set<string>();
  const unique: T[] = [];

  for (const entry of entries) {
    const type = entry.type.trim().toLowerCase();
    const title = normalizeTitle(entry.title);

    if (
      !type ||
      type.startsWith('deddy.') ||
      DEDDY_NATIVE_DUPLICATE_TYPES.has(type) ||
      seenTypes.has(type) ||
      (title.length > 0 && seenTitles.has(title))
    ) {
      continue;
    }

    seenTypes.add(type);
    if (title) seenTitles.add(title);
    unique.push(entry);
  }

  return unique;
}
