import {
  DEFAULT_CANDLE_COLORS,
  sanitizeCandleColors,
  type Candle,
  type CandleColorConfig,
  type MarketType,
  type Timeframe,
} from '../types/market';
import { type IndicatorInstance } from '../indicators/types';
import { createDefaultIndicators } from '../services/paperStorage';
import { sanitizeSavedIndicatorsList } from '../services/paperStorage';
import {
  isTimeframeSupportedForMarket,
  safeJsonParse,
  validateAuthPhotoUrl,
  validateCandleColorsInput,
  validateLastActivity,
} from '../validation/index';

export type MainScreen = 'assets' | 'chart' | 'backtest' | 'trade' | 'history' | 'account';
export const LOCAL_MAIN_SCREEN_KEY = 'pm_terminal_main_screen_v7';
export const LOCAL_CROSSHAIR_KEY = 'pm_chart_crosshair_enabled_v1';
export const SCREEN_TRANSITION_MS = 480;
export const SCREEN_TRANSITION_SWAP_MS = 170;
export const SCREEN_META: Record<MainScreen, { label: string }> = {
  assets: { label: 'Aset' },
  chart: { label: 'Chart' },
  backtest: { label: 'Backtest' },
  trade: { label: 'Trade' },
  history: { label: 'Riwayat' },
  account: { label: 'Akun' },
};

export function readMainScreen(): MainScreen {
  if (typeof window === 'undefined') return 'chart';
  try {
    const raw = window.localStorage.getItem(LOCAL_MAIN_SCREEN_KEY);
    return raw === 'chart' || raw === 'backtest' || raw === 'trade' || raw === 'history' || raw === 'account' || raw === 'assets' ? raw : 'chart';
  } catch {
    return 'chart';
  }
}

/** Crosshair is enabled by default; an explicit local preference survives reloads. */
export function readCrosshairPreference(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(LOCAL_CROSSHAIR_KEY);
    return raw === null ? true : raw === '1';
  } catch {
    return true;
  }
}

export function saveCrosshairPreference(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_CROSSHAIR_KEY, enabled ? '1' : '0');
  } catch {
    // Storage may be unavailable in private/restricted browsing contexts.
  }
}

export function resolveTimeframeForMarket(tf: Timeframe, market: MarketType): Timeframe {
  return isTimeframeSupportedForMarket(tf, market) ? tf : '1m';
}

export function getSafePhotoUrl(rawUrl: string | null | undefined): string | null {
  const res = validateAuthPhotoUrl(rawUrl);
  return res.ok ? res.value : null;
}

// fitur jam WITA dihapus dari aplikasi (permintaan produk).
// Sinkronisasi waktu server tetap berjalan untuk kebutuhan stream kline.

export const INITIAL_INDICATORS: IndicatorInstance[] = createDefaultIndicators();

export function filterValidIndicators(rawList: unknown): IndicatorInstance[] {
  return sanitizeSavedIndicatorsList(rawList);
}

export const INITIAL_BAR_LIMIT = 1000;
export const CORE_PREFETCH_TFS: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export function capCandlesLength(list: Candle[]): Candle[] {
  return list.length > INITIAL_BAR_LIMIT ? list.slice(list.length - INITIAL_BAR_LIMIT) : list;
}

export interface FavoriteAssetTarget {
  symbol: string;
  market: MarketType;
}

export const LOCAL_FAVORITES_KEY = 'bt_local_favorites_v1';

export function getLocalFavorites(): FavoriteAssetTarget[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_FAVORITES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is FavoriteAssetTarget =>
        Boolean(item) &&
        typeof item.symbol === 'string' &&
        (item.market === 'spot' || item.market === 'futures')
    );
  } catch {
    return [];
  }
}

export function setLocalFavorites(list: FavoriteAssetTarget[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export interface LastActivity {
  symbol: string;
  market: MarketType;
  timeframe: Timeframe;
}

export const LOCAL_LAST_ACTIVITY_KEY = 'bt_last_activity_v2';

export function getLastActivity(): LastActivity {
  if (typeof window === 'undefined') return { symbol: 'BTCUSDT', market: 'spot', timeframe: '15m' };
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(LOCAL_LAST_ACTIVITY_KEY); } catch { return { symbol: 'BTCUSDT', market: 'spot', timeframe: '15m' }; }
  if (!raw) return { symbol: 'BTCUSDT', market: 'spot', timeframe: '15m' };
  const parsedRes = safeJsonParse<unknown>(raw, 'lastActivity', 4096);
  if (!parsedRes.ok) return { symbol: 'BTCUSDT', market: 'spot', timeframe: '15m' };
  const actRes = validateLastActivity(parsedRes.value);
  return actRes.ok ? actRes.value : { symbol: 'BTCUSDT', market: 'spot', timeframe: '15m' };
}

export function setLastActivity(activity: LastActivity): void {
  if (typeof window === 'undefined') return;
  const actRes = validateLastActivity(activity);
  if (!actRes.ok) return;
  try {
    window.localStorage.setItem(LOCAL_LAST_ACTIVITY_KEY, JSON.stringify(actRes.value));
  } catch {
    // Ignore storage quota errors
  }
}

export const LOCAL_CANDLE_COLORS_KEY = 'bt_candle_colors_v1';

export function loadSavedCandleColorsSync(): CandleColorConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_CANDLE_COLORS };
  let raw: string | null = null;
  try { raw = window.localStorage.getItem(LOCAL_CANDLE_COLORS_KEY); } catch { return { ...DEFAULT_CANDLE_COLORS }; }
  if (!raw) return { ...DEFAULT_CANDLE_COLORS };
  const parsedRes = safeJsonParse<unknown>(raw, 'candleColors', 4096);
  if (!parsedRes.ok) return { ...DEFAULT_CANDLE_COLORS };
  const validRes = validateCandleColorsInput(parsedRes.value);
  return sanitizeCandleColors(validRes.ok ? validRes.value : parsedRes.value);
}

export function saveCandleColorsSync(colors: CandleColorConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_CANDLE_COLORS_KEY, JSON.stringify(colors));
  } catch {
    // Ignore storage quota errors
  }
}
