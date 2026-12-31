import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import { type VelaChartPanelHandle } from '../components/VelaChartPanel';
import { installDeviceScaleEngine } from '../services/deviceScale';
import { loadLocalIndicatorsSync } from '../services/paperStorage';
import {
  type Candle,
  type CandleColorConfig,
  type LiveTicker,
  type MarketType,
  type Timeframe,
} from '../types/market';
import { type FinInstrument, type FinSourceId } from '../services/financialSources';
import { type IndicatorInstance } from '../indicators/types';
import {
  INITIAL_INDICATORS,
  LOCAL_MAIN_SCREEN_KEY,
  SCREEN_META,
  SCREEN_TRANSITION_MS,
  SCREEN_TRANSITION_SWAP_MS,
  filterValidIndicators,
  getLastActivity,
  loadSavedCandleColorsSync,
  readCrosshairPreference,
  readMainScreen,
  saveCandleColorsSync,
  saveCrosshairPreference,
  setLastActivity,
  type MainScreen,
} from './terminalHelpers';
import { consumeTerminalEntryIntent } from './entryIntent';

export interface TerminalShellState {
  activeScreen: MainScreen;
  setActiveScreen: Dispatch<SetStateAction<MainScreen>>;
  crosshairEnabled: boolean;
  setCrosshairEnabled: Dispatch<SetStateAction<boolean>>;
  symbol: string;
  setSymbol: Dispatch<SetStateAction<string>>;
  market: MarketType;
  setMarket: Dispatch<SetStateAction<MarketType>>;
  timeframe: Timeframe;
  setTimeframe: Dispatch<SetStateAction<Timeframe>>;
  pricePrecision: number;
  setPricePrecision: Dispatch<SetStateAction<number>>;
  tickSize: number;
  setTickSize: Dispatch<SetStateAction<number>>;
  candles: Candle[];
  setCandles: Dispatch<SetStateAction<Candle[]>>;
  candlesRef: RefObject<Candle[]>;
  candlesContextKey: string;
  setCandlesContextKey: Dispatch<SetStateAction<string>>;
  candlesContextKeyRef: RefObject<string>;
  liveVerifiedContextKey: string;
  setLiveVerifiedContextKey: Dispatch<SetStateAction<string>>;
  liveVerifiedTickerKey: string;
  setLiveVerifiedTickerKey: Dispatch<SetStateAction<string>>;
  ticker: { value: LiveTicker; market: MarketType } | null;
  setTicker: Dispatch<SetStateAction<{ value: LiveTicker; market: MarketType } | null>>;
  finInstrument: FinInstrument | null;
  setFinInstrument: Dispatch<SetStateAction<FinInstrument | null>>;
  finInstrumentRef: RefObject<FinInstrument | null>;
  isSearchOpen: boolean;
  setIsSearchOpen: Dispatch<SetStateAction<boolean>>;
  searchMode: 'assets' | 'chart';
  setSearchMode: Dispatch<SetStateAction<'assets' | 'chart'>>;
  searchProvider: 'global' | 'binance' | FinSourceId;
  setSearchProvider: Dispatch<SetStateAction<'global' | 'binance' | FinSourceId>>;
  searchInitialQuery: string;
  setSearchInitialQuery: Dispatch<SetStateAction<string>>;
  openAssetSearch: (
    mode: 'assets' | 'chart',
    provider?: 'global' | 'binance' | FinSourceId,
    initialQuery?: string,
  ) => void;
  assetHomeView: 'all' | 'ranking' | 'providers' | 'favorites';
  setAssetHomeView: Dispatch<SetStateAction<'all' | 'ranking' | 'providers' | 'favorites'>>;
  loading: boolean;
  setLoading: Dispatch<SetStateAction<boolean>>;
  error: string | null;
  setError: Dispatch<SetStateAction<string | null>>;
  streamStatus: 'connecting' | 'live' | 'reconnecting' | 'error';
  setStreamStatus: Dispatch<SetStateAction<'connecting' | 'live' | 'reconnecting' | 'error'>>;
  isIndicatorsOpen: boolean;
  setIsIndicatorsOpen: Dispatch<SetStateAction<boolean>>;
  isCandleColorOpen: boolean;
  setIsCandleColorOpen: Dispatch<SetStateAction<boolean>>;
  isTradeWorkspaceOpen: boolean;
  setIsTradeWorkspaceOpen: Dispatch<SetStateAction<boolean>>;
  isAccountOpen: boolean;
  setIsAccountOpen: Dispatch<SetStateAction<boolean>>;
  isEngineInfoOpen: boolean;
  setIsEngineInfoOpen: Dispatch<SetStateAction<boolean>>;
  editingIndicatorId: string | null;
  setEditingIndicatorId: Dispatch<SetStateAction<string | null>>;
  screenTransition: { label: string; phase: 'in' | 'out' } | null;
  setScreenTransition: Dispatch<SetStateAction<{ label: string; phase: 'in' | 'out' } | null>>;
  screenTransitionTimersRef: RefObject<number[]>;
  navigateMainScreen: (screen: MainScreen) => void;
  candleColors: CandleColorConfig;
  setCandleColors: Dispatch<SetStateAction<CandleColorConfig>>;
  appRootRef: RefObject<HTMLDivElement | null>;
  chartHandleRef: RefObject<VelaChartPanelHandle | null>;
  activeIndicators: IndicatorInstance[];
  setActiveIndicators: Dispatch<SetStateAction<IndicatorInstance[]>>;
  latestIndicatorsRef: RefObject<IndicatorInstance[]>;
  userMutatedIndicatorsRef: RefObject<boolean>;
  userMutatedWatchlistRef: RefObject<boolean>;
  userMutatedWorkspaceRef: RefObject<boolean>;
  userMutatedCandleColorsRef: RefObject<boolean>;
  hasSavedIndicatorsTierRef: RefObject<boolean>;
  hydratedScopedWorkspaceUidRef: RefObject<string | null>;
  lastLocalIndicatorEditAtMsRef: RefObject<number>;
  hasSettledAuthIndicatorsHydrationRef: RefObject<boolean>;
  pendingWorkspaceBackupTimerRef: RefObject<ReturnType<typeof setTimeout> | null>;
  pendingIndicatorLocalTimerRef: RefObject<ReturnType<typeof setTimeout> | null>;
}

export function useTerminalShellState(): TerminalShellState {
  // Intent masuk dari Gerbang Jelajah (hub web) — dibaca sekali, lalu hangus.
  const [entryIntent] = useState(() => consumeTerminalEntryIntent());
  const [activeScreen, setActiveScreen] = useState<MainScreen>(
    () => entryIntent?.screen ?? readMainScreen(),
  );
  useEffect(() => {
    try { window.localStorage.setItem(LOCAL_MAIN_SCREEN_KEY, activeScreen); } catch { /* local screen restore is best effort */ }
  }, [activeScreen]);
  const [crosshairEnabled, setCrosshairEnabled] = useState<boolean>(() => readCrosshairPreference());
  useEffect(() => { saveCrosshairPreference(crosshairEnabled); }, [crosshairEnabled]);

  // Device scale engine: maps the real viewport to the logical design width
  // and drives the pm-tier / pm-orient / pm-short classes on <html>.
  useEffect(() => installDeviceScaleEngine(), []);

  // UI sound feedback is synthesized (no audio assets) and always on: every
  // button press plays a sound via the global capture listener (soundEngine).

  const [initialActivity] = useState(() => getLastActivity());
  const [symbol, setSymbol] = useState(initialActivity.symbol);
  const [market, setMarket] = useState<MarketType>(initialActivity.market);
  const [timeframe, setTimeframe] = useState<Timeframe>(initialActivity.timeframe);
  useEffect(() => {
    setLastActivity({ symbol, market, timeframe });
  }, [symbol, market, timeframe]);
  const [pricePrecision, setPricePrecision] = useState(2);
  const [tickSize, setTickSize] = useState(0.01);

  const [candles, setCandles] = useState<Candle[]>([]);
  const candlesRef = useRef<Candle[]>(candles);
  candlesRef.current = candles;
  const [candlesContextKey, setCandlesContextKey] = useState('');
  const candlesContextKeyRef = useRef(candlesContextKey);
  candlesContextKeyRef.current = candlesContextKey;
  const [liveVerifiedContextKey, setLiveVerifiedContextKey] = useState('');
  const [liveVerifiedTickerKey, setLiveVerifiedTickerKey] = useState('');
  const [ticker, setTicker] = useState<{ value: LiveTicker; market: MarketType } | null>(null);
  // aset non-Binance (OKX, Kraken, Frankfurter, …).
  const [finInstrument, setFinInstrument] = useState<FinInstrument | null>(null);
  const finInstrumentRef = useRef<FinInstrument | null>(null);
  finInstrumentRef.current = finInstrument;
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  // mode pencarian – 'assets' (lengkap & detail, Workspace Aset) atau
  // 'chart' (ringkas & kosong tanpa pengelompokan, langsung dari Chart).
  const [searchMode, setSearchMode] = useState<'assets' | 'chart'>('assets');
  const [searchProvider, setSearchProvider] = useState<'global' | 'binance' | FinSourceId>('global');
  const [searchInitialQuery, setSearchInitialQuery] = useState('');
  const openAssetSearch = useCallback(
    (
      mode: 'assets' | 'chart',
      provider: 'global' | 'binance' | FinSourceId = 'global',
      initialQuery = '',
    ) => {
      setSearchMode(mode);
      setSearchProvider(provider);
      setSearchInitialQuery(initialQuery);
      setIsSearchOpen(true);
    },
    [],
  );
  const [assetHomeView, setAssetHomeView] = useState<'all' | 'ranking' | 'providers' | 'favorites'>('all');
  // Hub "Cari aset" / "Buka Penyedia": begitu terminal mount, buka pencarian dengan filter yang diminta.
  const entryQuery = entryIntent?.searchQuery ?? '';
  const entryProvider = entryIntent?.searchProvider ?? 'global';
  const entryOpenSearch = Boolean(entryIntent?.openSearch || entryQuery || entryIntent?.searchProvider);
  useEffect(() => {
    if (entryOpenSearch) {
      openAssetSearch(entryIntent?.screen === 'assets' ? 'assets' : 'chart', entryProvider, entryQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [streamStatus, setStreamStatus] = useState<
    'connecting' | 'live' | 'reconnecting' | 'error'
  >('connecting');

  const [isIndicatorsOpen, setIsIndicatorsOpen] = useState(false);
  const [isCandleColorOpen, setIsCandleColorOpen] = useState(false);
  const [isTradeWorkspaceOpen, setIsTradeWorkspaceOpen] = useState(activeScreen === 'trade' || activeScreen === 'history');
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [isEngineInfoOpen, setIsEngineInfoOpen] = useState(false);
  const [editingIndicatorId, setEditingIndicatorId] = useState<string | null>(null);
  // Workspace transition: a brief premium loading veil between workspaces.
  const [screenTransition, setScreenTransition] = useState<{ label: string; phase: 'in' | 'out' } | null>(null);
  const screenTransitionTimersRef = useRef<number[]>([]);
  const clearScreenTransitionTimers = useCallback(() => {
    const timers = screenTransitionTimersRef.current;
    screenTransitionTimersRef.current = [];
    timers.forEach((timer) => window.clearTimeout(timer));
  }, []);
  const navigateMainScreen = useCallback((screen: MainScreen) => {
    clearScreenTransitionTimers();
    const label = SCREEN_META[screen]?.label ?? '';
    setScreenTransition({ label, phase: 'in' });
    screenTransitionTimersRef.current.push(window.setTimeout(() => {
      setActiveScreen(screen);
      setIsSearchOpen(false);
      setIsIndicatorsOpen(false);
      setIsCandleColorOpen(false);
      setIsTradeWorkspaceOpen(screen === 'trade' || screen === 'history');
      setIsAccountOpen(false);
      setIsEngineInfoOpen(false);
    }, SCREEN_TRANSITION_SWAP_MS));
    screenTransitionTimersRef.current.push(window.setTimeout(() => {
      setScreenTransition((current) => (current ? { ...current, phase: 'out' } : current));
    }, SCREEN_TRANSITION_MS - 170));
    screenTransitionTimersRef.current.push(window.setTimeout(() => {
      setScreenTransition(null);
    }, SCREEN_TRANSITION_MS));
  }, [clearScreenTransitionTimers]);
  useEffect(() => clearScreenTransitionTimers, [clearScreenTransitionTimers]);
  const [candleColors, setCandleColors] = useState<CandleColorConfig>(() =>
    loadSavedCandleColorsSync()
  );

  useEffect(() => {
    saveCandleColorsSync(candleColors);
  }, [candleColors]);

  const appRootRef = useRef<HTMLDivElement>(null);
  const chartHandleRef = useRef<VelaChartPanelHandle>(null);

  const [activeIndicators, setActiveIndicators] = useState<IndicatorInstance[]>(() => {
    const saved = loadLocalIndicatorsSync();
    return saved ? filterValidIndicators(saved.indicators) : INITIAL_INDICATORS;
  });
  const latestIndicatorsRef = useRef<IndicatorInstance[]>(activeIndicators);
  latestIndicatorsRef.current = activeIndicators;
  const userMutatedIndicatorsRef = useRef(false);
  const userMutatedWatchlistRef = useRef(false);
  const userMutatedWorkspaceRef = useRef(false);
  const userMutatedCandleColorsRef = useRef(false);
  const hasSavedIndicatorsTierRef = useRef(false);
  const hydratedScopedWorkspaceUidRef = useRef<string | null>(null);
  const lastLocalIndicatorEditAtMsRef = useRef(0);
  const hasSettledAuthIndicatorsHydrationRef = useRef(false);
  const pendingWorkspaceBackupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingIndicatorLocalTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  return {
    activeScreen,
    setActiveScreen,
    crosshairEnabled,
    setCrosshairEnabled,
    symbol,
    setSymbol,
    market,
    setMarket,
    timeframe,
    setTimeframe,
    pricePrecision,
    setPricePrecision,
    tickSize,
    setTickSize,
    candles,
    setCandles,
    candlesRef,
    candlesContextKey,
    setCandlesContextKey,
    candlesContextKeyRef,
    liveVerifiedContextKey,
    setLiveVerifiedContextKey,
    liveVerifiedTickerKey,
    setLiveVerifiedTickerKey,
    ticker,
    setTicker,
    finInstrument,
    setFinInstrument,
    finInstrumentRef,
    isSearchOpen,
    setIsSearchOpen,
    searchMode,
    setSearchMode,
    searchProvider,
    setSearchProvider,
    searchInitialQuery,
    setSearchInitialQuery,
    openAssetSearch,
    assetHomeView,
    setAssetHomeView,
    loading,
    setLoading,
    error,
    setError,
    streamStatus,
    setStreamStatus,
    isIndicatorsOpen,
    setIsIndicatorsOpen,
    isCandleColorOpen,
    setIsCandleColorOpen,
    isTradeWorkspaceOpen,
    setIsTradeWorkspaceOpen,
    isAccountOpen,
    setIsAccountOpen,
    isEngineInfoOpen,
    setIsEngineInfoOpen,
    editingIndicatorId,
    setEditingIndicatorId,
    screenTransition,
    setScreenTransition,
    screenTransitionTimersRef,
    navigateMainScreen,
    candleColors,
    setCandleColors,
    appRootRef,
    chartHandleRef,
    activeIndicators,
    setActiveIndicators,
    latestIndicatorsRef,
    userMutatedIndicatorsRef,
    userMutatedWatchlistRef,
    userMutatedWorkspaceRef,
    userMutatedCandleColorsRef,
    hasSavedIndicatorsTierRef,
    hydratedScopedWorkspaceUidRef,
    lastLocalIndicatorEditAtMsRef,
    hasSettledAuthIndicatorsHydrationRef,
    pendingWorkspaceBackupTimerRef,
    pendingIndicatorLocalTimerRef,
  };
}
