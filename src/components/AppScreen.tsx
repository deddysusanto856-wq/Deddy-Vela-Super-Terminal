import { lazy, Suspense, useState } from 'react';
import type { Dispatch, RefObject, SetStateAction } from 'react';
import {
  Activity,
  BarChart3,
  Clock3,
  Crosshair,
  Info,
  Layers,
  Maximize2,
  MoreHorizontal,
  Search,
  Star,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
// Engine chart tunggal: Vela™ (@luxalgo/vela) dengan seluruh fitur terintegrasi.
const VelaChartPanel = lazy(() => import('./VelaChartPanel'));
import { AutoStrategyOverlay } from './AutoStrategyOverlay';
const AssetHomeScreen = lazy(() => import('./AssetHomeScreen').then((m) => ({default: m.AssetHomeScreen})));
const AccountOverviewScreen = lazy(() => import('./AccountOverviewScreen').then((m) => ({default: m.AccountOverviewScreen})));
const QuickActionsPanel = lazy(() => import('./QuickActionsPanel').then((m) => ({default: m.QuickActionsPanel})));
const AssetSearchModal = lazy(() => import('./AssetSearchModal').then((m) => ({default: m.AssetSearchModal})));
const IndicatorLibraryModal = lazy(() => import('./IndicatorLibraryModal').then((m) => ({default: m.IndicatorLibraryModal})));
const CandleColorModal = lazy(() => import('./CandleColorModal').then((m) => ({default: m.CandleColorModal})));
const AuthAccountModal = lazy(() => import('./AuthAccountModal').then((m) => ({default: m.AuthAccountModal})));
const PaperTradingModal = lazy(() => import('./PaperTradingModal').then((m) => ({default: m.PaperTradingModal})));
const EngineInfoModal = lazy(() => import('./EngineInfoModal').then((m) => ({default: m.EngineInfoModal})));
import type { UnifiedNativeIndicatorInfo, VelaChartPanelHandle } from './VelaChartPanel';
import { ErrorBoundary } from './ErrorBoundary';
import { formatCompactVolume, formatPrice } from '../services/binanceApi';
import { validateCandleColorsInput } from '../validation/index';
import {
  DEFAULT_CANDLE_COLORS,
  type Candle,
  type CandleColorConfig,
  type LiveTicker,
  type MarketType,
  type SymbolAsset,
  type Timeframe,
} from '../types/market';
import { type PaperOrder, type PaperOrderSide } from '../types/paperTrading';
import { type IndicatorDefinition, type IndicatorId, type IndicatorInstance } from '../indicators/types';
import { type FinInstrument, type FinSourceId } from '../services/financialSources';
import { type LocalUser as User } from '../services/localAuth';
import { type WatchlistRecord } from '../services/localWorkspaceDb';
import { type DeddyOrderLine } from '../vela/deddyOverlays';
import { type TerminalMarketRef } from '../vela/marketMap';
import {
  getSafePhotoUrl,
  type FavoriteAssetTarget,
  type MainScreen,
} from '../app/terminalHelpers';

export interface AppScreenProps {
  appRootRef: RefObject<HTMLDivElement | null>;
  activeScreen: MainScreen;
  navigateMainScreen: (screen: MainScreen) => void;
  openPaperOrdersCount: number;
  openPaperOrders: PaperOrder[];
  setIsQuickActionsOpen: Dispatch<SetStateAction<boolean>>;
  openAssetSearch: (
    mode: 'assets' | 'chart',
    provider?: 'global' | 'binance' | FinSourceId,
    initialQuery?: string,
  ) => void;
  searchProvider: 'global' | 'binance' | FinSourceId;
  searchInitialQuery: string;
  symbol: string;
  finInstrument: FinInstrument | null;
  setFinInstrument: Dispatch<SetStateAction<FinInstrument | null>>;
  market: MarketType;
  handleToggleCurrentWatchlist: () => Promise<void>;
  isCurrentInWatchlist: boolean;
  setAssetHomeView: Dispatch<SetStateAction<'all' | 'ranking' | 'providers' | 'favorites'>>;
  favoriteTargets: FavoriteAssetTarget[];
  currentPrice: number;
  activeTicker: LiveTicker | null;
  isUp: boolean;
  streamStatus: 'connecting' | 'live' | 'reconnecting' | 'error';
  setEditingIndicatorId: Dispatch<SetStateAction<string | null>>;
  setIsIndicatorsOpen: Dispatch<SetStateAction<boolean>>;
  activeIndicators: IndicatorInstance[];
  isCandleColorOpen: boolean;
  setIsCandleColorOpen: Dispatch<SetStateAction<boolean>>;
  candleColors: CandleColorConfig;
  user: User | null;
  syncStatus: 'local' | 'saving' | 'error';
  syncError: string | null;
  localNotice: string | null;
  setCrosshairEnabled: Dispatch<SetStateAction<boolean>>;
  crosshairEnabled: boolean;
  handleResetChartDefault: () => void;
  setIsAccountOpen: Dispatch<SetStateAction<boolean>>;
  velaOrderLines: DeddyOrderLine[];
  handleVelaMarketChange: (ref: TerminalMarketRef) => void;
  handleOpenVelaIndicatorSettings: (info: {
    instanceId: string | null;
    id: IndicatorId;
    params: Record<string, number | boolean | string>;
    visible: boolean;
  }) => string | null;
  handleSyncVelaIndicatorVisibility: (instanceId: string, visible: boolean) => void;
  chartHandleRef: RefObject<VelaChartPanelHandle | null>;
  timeframe: Timeframe;
  supportedTimeframes: { value: Timeframe; label: string }[];
  candles: Candle[];
  candlesContextKey: string;
  pricePrecision: number;
  tickSize: number;
  loading: boolean;
  error: string | null;
  handleSelectTimeframe: (tf: Timeframe) => void;
  handlePrefetchTimeframe: (tf: Timeframe) => void;
  handleLoadMoreHistory: () => void;
  handleRetryChart: () => void;
  handleToggleFavoriteAsset: (targetSym: string, targetMkt: MarketType) => Promise<void>;
  handleSelectAsset: (asset: SymbolAsset) => void;
  assetHomeView: 'all' | 'ranking' | 'providers' | 'favorites';
  authLoading: boolean;
  localDbRuntimeStatus: {
    configured: boolean;
    backingOff: boolean;
    backoffUntilMs: number;
    failureCount: number;
    mode: 'device-only';
  };
  paperBalance: number;
  paperInitialBalance: number;
  paperOrders: PaperOrder[];
  paperLivePrices: Record<string, number>;
  handleUpdatePaperBalance: (
    newBalance: number,
    resetInitial?: boolean,
    explicitInitialBalance?: number,
    auditAction?: string,
    auditDetails?: string
  ) => void;
  isQuickActionsOpen: boolean;
  isEngineInfoOpen: boolean;
  setIsEngineInfoOpen: Dispatch<SetStateAction<boolean>>;
  isSearchOpen: boolean;
  setIsSearchOpen: Dispatch<SetStateAction<boolean>>;
  searchMode: 'assets' | 'chart';
  handleSelectFinInstrument: (inst: FinInstrument) => void;
  isIndicatorsOpen: boolean;
  handleAddIndicator: (def: IndicatorDefinition) => void;
  handleRemoveIndicator: (instanceId: string) => void;
  handleToggleIndicatorVisibility: (instanceId: string) => void;
  handleUpdateIndicatorParams: (
    instanceId: string,
    paramPatch: Record<string, number | boolean | string>
  ) => void;
  flushIndicatorSyncNow: () => void;
  editingIndicatorId: string | null;
  userMutatedCandleColorsRef: RefObject<boolean>;
  setCandleColors: Dispatch<SetStateAction<CandleColorConfig>>;
  isAccountOpen: boolean;
  effectiveWatchlist: WatchlistRecord[];
  handleLocalSignIn: (
    email: string,
    password: string,
    displayName: string,
    createAccount: boolean
  ) => Promise<void>;
  handleSignOut: () => Promise<void>;
  handleSelectWatchlistAsset: (
    sym: string,
    mkt: MarketType,
    sourceId?: string,
    finNative?: string,
  ) => void;
  handleRemoveWatchlistItem: (sym: string, mkt: MarketType) => Promise<void>;
  isTradeWorkspaceOpen: boolean;
  handleOpenPaperOrder: (params: {
    symbol: string;
    market: MarketType;
    side: PaperOrderSide;
    lots: number;
    count?: number;
    leverage: number;
    entryPrice: number;
    takeProfit?: number | null;
    stopLoss?: number | null;
    sourceId?: string;
    finNative?: string;
  }) => boolean;
  handleClosePaperOrder: (orderId: string, exitPrice: number) => void;
  handleCloseAllPaperOrders: () => void;
  handleUpdatePaperOrderTargets: (
    orderId: string,
    takeProfit: number | null,
    stopLoss: number | null
  ) => void;
  handleUpdateAssetPaperOrderTargets: (
    targetSymbol: string,
    targetMarket: MarketType,
    takeProfit: number | null | undefined,
    stopLoss: number | null | undefined,
    sideFilter?: PaperOrderSide | 'ALL',
    sourceId?: string
  ) => void;
  screenTransition: { label: string; phase: 'in' | 'out' } | null;
}

export function AppScreen(props: AppScreenProps) {
  const [nativeIndicators, setNativeIndicators] = useState<UnifiedNativeIndicatorInfo[]>([]);
  const {
    appRootRef,
    activeScreen,
    navigateMainScreen,
    openPaperOrdersCount,
    openPaperOrders,
    setIsQuickActionsOpen,
    openAssetSearch,
    searchProvider,
    searchInitialQuery,
    symbol,
    finInstrument,
    setFinInstrument,
    market,
    handleToggleCurrentWatchlist,
    isCurrentInWatchlist,
    setAssetHomeView,
    favoriteTargets,
    currentPrice,
    activeTicker,
    isUp,
    streamStatus,
    setEditingIndicatorId,
    setIsIndicatorsOpen,
    activeIndicators,
    isCandleColorOpen,
    setIsCandleColorOpen,
    candleColors,
    user,
    syncStatus,
    syncError,
    localNotice,
    setCrosshairEnabled,
    crosshairEnabled,
    handleResetChartDefault,
    setIsAccountOpen,
    velaOrderLines,
    handleVelaMarketChange,
    handleOpenVelaIndicatorSettings,
    handleSyncVelaIndicatorVisibility,
    chartHandleRef,
    timeframe,
    supportedTimeframes,
    candles,
    candlesContextKey,
    pricePrecision,
    tickSize,
    loading,
    error,
    handleSelectTimeframe,
    handlePrefetchTimeframe,
    handleLoadMoreHistory,
    handleRetryChart,
    handleToggleFavoriteAsset,
    handleSelectAsset,
    assetHomeView,
    authLoading,
    localDbRuntimeStatus,
    paperBalance,
    paperInitialBalance,
    paperOrders,
    paperLivePrices,
    handleUpdatePaperBalance,
    isQuickActionsOpen,
    isEngineInfoOpen,
    setIsEngineInfoOpen,
    isSearchOpen,
    setIsSearchOpen,
    searchMode,
    handleSelectFinInstrument,
    isIndicatorsOpen,
    handleAddIndicator,
    handleRemoveIndicator,
    handleToggleIndicatorVisibility,
    handleUpdateIndicatorParams,
    flushIndicatorSyncNow,
    editingIndicatorId,
    userMutatedCandleColorsRef,
    setCandleColors,
    isAccountOpen,
    effectiveWatchlist,
    handleLocalSignIn,
    handleSignOut,
    handleSelectWatchlistAsset,
    handleRemoveWatchlistItem,
    isTradeWorkspaceOpen,
    handleOpenPaperOrder,
    handleClosePaperOrder,
    handleCloseAllPaperOrders,
    handleUpdatePaperOrderTargets,
    handleUpdateAssetPaperOrderTargets,
    screenTransition,
  } = props;
  return (
    <div
      ref={appRootRef}
      className="pm-app-shell min-h-0 w-full overflow-x-hidden overflow-y-hidden text-[#F2F0EB]"
    >
      <aside className="pm-side-rail" aria-label="Navigasi utama terminal">
        <div className="pm-rail-logo" aria-hidden="true">
          {/* Monogram Deddy ST: piringan obsidian + inisial emas champagne */}
          <span
            className="flex h-[26px] w-[26px] items-center justify-center rounded-[8px]"
            style={{
              background: 'linear-gradient(135deg, rgba(245,201,112,0.14), rgba(217,155,56,0.05))',
              border: '1px solid rgba(234,179,84,0.45)',
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.10), 0 0 10px rgba(217,155,56,0.18)',
            }}
          >
            <span
              style={{
                fontFamily: "'Plus Jakarta Sans',system-ui,sans-serif",
                fontWeight: 800,
                fontSize: 10,
                letterSpacing: '0.02em',
                background: 'linear-gradient(135deg,#F5C970 0%,#EAB354 55%,#D99B38 100%)',
                WebkitBackgroundClip: 'text',
                backgroundClip: 'text',
                color: 'transparent',
                lineHeight: 1,
              }}
            >
              DST
            </span>
          </span>
        </div>
        <nav className="pm-rail-nav">
          {([
            ['assets', 'Aset', Search],
            ['chart', 'Chart', BarChart3],
            ['trade', 'Trade', Activity],
            ['history', 'Riwayat', Clock3],
            ['account', 'Akun', UserIcon],
          ] as const).map(([id, label, RailIcon]) => (
            <button
              key={id}
              type="button"
              className={activeScreen === id ? 'active' : ''}
              aria-current={activeScreen === id ? 'page' : undefined}
              title={label}
              onClick={() => navigateMainScreen(id as MainScreen)}
            >
              <RailIcon size={19} />
              <span>{label}</span>
              {id === 'trade' && openPaperOrdersCount > 0 ? (
                <span className="pm-railnav-badge">{openPaperOrdersCount}</span>
              ) : null}
            </button>
          ))}
        </nav>
        <div className="pm-rail-foot">
          <div className="pm-rail-live"><span className="pm-rail-live-dot" />LIVE</div>
          <button
            type="button"
            className="pm-rail-more"
            title="Aksi cepat & alat terminal"
            aria-label="Aksi cepat"
            onClick={() => setIsQuickActionsOpen(true)}
          >
            <MoreHorizontal size={19} />
          </button>
        </div>
      </aside>
      <div className="pm-shell-col">
      {activeScreen === 'chart' && (<>
      {/* Top Terminal Toolbar */}
      <header className="pm-app-header flex flex-wrap lg:flex-nowrap items-center justify-between gap-1.5 sm:gap-2 shrink-0">
        {/* Zone 1: Asset Pair, Watchlist & Live Price */}
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-start gap-1.5 sm:gap-2 min-w-0 w-full sm:w-auto">
          <div className="flex items-center gap-1.5 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => {
                // Pencarian aset global lintas seluruh 21 API publik
                openAssetSearch('chart', 'global', '');
              }}
              title="Ganti aset – cari dari seluruh 21 API publik tanpa key"
              aria-label="Cari aset untuk chart"
              className="min-h-[40px] flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#0B0B0D] hover:bg-white/[0.07] active:bg-white/[0.1] border border-white/[0.1] transition-colors shrink-0"
            >
              <Search className="w-4 h-4 text-[#EAB354] shrink-0" />
              <span className="text-sm sm:text-base font-semibold text-[#F2F0EB] whitespace-nowrap">
                {symbol}
              </span>
              <span className="text-xs text-stone-400 whitespace-nowrap">
                {finInstrument
                  ? finInstrument.seriesKind === 'close' ? ' · Harian' : ' · Live'
                  : market === 'futures' ? 'Perp' : 'Spot'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleCurrentWatchlist()}
              title={
                isCurrentInWatchlist
                  ? 'Hapus dari Aset Favorit'
                  : 'Simpan ke Aset Favorit'
              }
              aria-label="Toggle Favorit"
              className={`w-10 h-10 flex items-center justify-center rounded-xl border transition-colors shrink-0 ${
                isCurrentInWatchlist
                  ? 'bg-[#D99B38]/15 border-[#EAB354]/45 text-[#EAB354]'
                  : 'bg-[#0B0B0D] hover:bg-white/[0.07] border-white/[0.1] text-stone-400 hover:text-[#F5C970]'
              }`}
            >
              <Star
                className={`w-4 h-4 ${
                  isCurrentInWatchlist ? 'fill-[#EAB354] text-[#EAB354]' : ''
                }`}
              />
            </button>

            <button
              type="button"
              onClick={() => {
                // favorit dikelola di Workspace Aset (tab Favorit).
                setAssetHomeView('favorites');
                navigateMainScreen('assets');
              }}
              title="Lihat semua aset favorit tersimpan di Workspace Aset"
              aria-label={`Lihat aset favorit (${favoriteTargets.length})`}
              className="min-h-[40px] hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#0B0B0D] hover:bg-white/[0.07] active:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-stone-200 transition-colors shrink-0 whitespace-nowrap"
            >
              <Star className="w-3.5 h-3.5 fill-[#EAB354] text-[#EAB354] shrink-0" />
              <span className="hidden xl:inline">Favorit</span>
              <span className="font-mono text-[#F5C970] tabular-nums">
                ({favoriteTargets.length})
              </span>
            </button>
          </div>

          <div className="flex w-full sm:w-auto items-center justify-between sm:justify-start gap-2 min-w-0 overflow-hidden">
            <div className="flex items-baseline gap-1.5 min-w-0">
              <span
                className={`font-mono text-sm sm:text-base font-semibold tabular-nums whitespace-nowrap truncate ${
                  isUp ? 'text-[#22C58B]' : 'text-[#E5484D]'
                }`}
              >
                {currentPrice > 0 ? formatPrice(currentPrice, pricePrecision) : '-'}
              </span>
              {activeTicker && (
                <span
                  className={`font-mono text-xs tabular-nums whitespace-nowrap shrink-0 ${
                    isUp ? 'text-[#22C58B]' : 'text-[#E5484D]'
                  }`}
                >
                  {isUp ? '+' : ''}
                  {activeTicker.priceChangePercent.toFixed(2)}%
                </span>
              )}
            </div>

            {activeTicker && (
              <div className="hidden 2xl:flex items-center gap-3 text-xs text-stone-400 border-l border-white/[0.08] pl-3 shrink-0">
                <div>
                  <span className="text-stone-500 mr-1">H</span>
                  <span className="font-mono text-stone-200">
                    {formatPrice(activeTicker.highPrice, pricePrecision)}
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 mr-1">L</span>
                  <span className="font-mono text-stone-200">
                    {formatPrice(activeTicker.lowPrice, pricePrecision)}
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 mr-1">Vol</span>
                  <span className="font-mono text-stone-200">
                    {activeTicker.quoteVolume > 0
                      ? formatCompactVolume(activeTicker.quoteVolume)
                      : activeTicker.volume > 0
                      ? formatCompactVolume(activeTicker.volume)
                      : '-'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Zone 2 & Zone 3: Stream & Icon-Only Action Controls (jam dihapus current release) */}
        <div className="flex flex-wrap sm:flex-nowrap items-center justify-between lg:justify-end gap-1.5 sm:gap-2 w-full sm:w-auto shrink-0">
          <div className="flex items-center justify-between sm:justify-start gap-1.5 w-full sm:w-auto shrink-0">
            <div
              data-stream-pill
              className="inline-flex items-center gap-1.5 px-2.5 h-10 rounded-xl bg-[#0B0B0D] border border-white/[0.1] text-xs text-stone-300 shrink-0"
              title={`Data Stream: ${streamStatus}`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  streamStatus === 'live'
                    ? 'bg-[#22C58B]'
                    : streamStatus === 'reconnecting' || streamStatus === 'connecting'
                    ? 'bg-[#EAB354] animate-pulse'
                    : 'bg-[#E5484D]'
                }`}
              />
              <span className="whitespace-nowrap">
                {streamStatus === 'live' ? 'Live' : 'Syncing'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={() => setIsEngineInfoOpen(true)}
              title="Info Engine Vela™ & Status 22 API Publik"
              aria-label="Info Engine & API"
              className="h-10 w-10 flex items-center justify-center rounded-xl bg-[#0B0B0D] hover:bg-white/[0.08] active:bg-white/[0.12] border border-[#EAB354]/30 text-[#F5C970] transition-colors shrink-0"
            >
              <Info className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingIndicatorId(null);
                setIsIndicatorsOpen(true);
              }}
              title={`Indikator (${activeIndicators.length})`}
              aria-label={`Indikator (${activeIndicators.length})`}
              className="pm-btn-labeled h-10 w-10 flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-b from-[#F5C970] to-[#D99B38] hover:brightness-105 active:brightness-95 text-[#0B0B0D] shadow-[0_4px_14px_rgba(217,155,56,0.28),inset_0_1px_0_rgba(255,255,255,0.35)] transition-all shrink-0"
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span className="pm-btn-label hidden" aria-hidden="true">Indikator</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCandleColorOpen(true)}
              title="Warna Candle"
              aria-label="Warna Candle"
              className="pm-btn-labeled h-10 w-10 flex items-center justify-center gap-1.5 rounded-xl bg-[#0B0B0D] hover:bg-white/[0.08] active:bg-white/[0.12] border border-white/[0.1] transition-colors shrink-0"
            >
              <span className="flex items-center gap-0.5 shrink-0" aria-hidden="true">
                <span
                  className="w-2.5 h-3.5 rounded-[2px]"
                  style={{ backgroundColor: candleColors.upColor }}
                />
                <span
                  className="w-2.5 h-3.5 rounded-[2px]"
                  style={{ backgroundColor: candleColors.downColor }}
                />
              </span>
              <span className="pm-btn-label hidden" aria-hidden="true">Warna Candle</span>
            </button>

            <button
              type="button"
              onClick={() => navigateMainScreen('trade')}
              title={`Trade${openPaperOrdersCount > 0 ? ` (${openPaperOrdersCount} posisi aktif)` : ''}`}
              aria-label={`Trade${openPaperOrdersCount > 0 ? ` (${openPaperOrdersCount} posisi aktif)` : ''}`}
              className={`h-10 w-10 flex items-center justify-center rounded-xl border transition-colors shrink-0 ${
                openPaperOrdersCount > 0
                  ? 'bg-[#22C58B]/15 hover:bg-[#22C58B]/25 border-[#22C58B]/40 text-[#22C58B]'
                  : 'bg-[#0B0B0D] hover:bg-white/[0.08] active:bg-white/[0.12] border-white/[0.1] text-[#F2F0EB]'
              }`}
            >
              <Wallet className="w-4 h-4 text-[#EAB354] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setCrosshairEnabled((enabled) => !enabled)}
              title={crosshairEnabled ? 'Matikan Crosshair' : 'Aktifkan Crosshair'}
              aria-label={crosshairEnabled ? 'Matikan Crosshair' : 'Aktifkan Crosshair'}
              aria-pressed={crosshairEnabled}
              data-crosshair-toggle
              className={`h-10 w-10 flex items-center justify-center rounded-xl border transition-colors shrink-0 ${
                crosshairEnabled
                  ? 'bg-[#D99B38]/18 border-[#EAB354]/50 text-[#F5C970] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]'
                  : 'bg-[#0B0B0D] hover:bg-white/[0.08] active:bg-white/[0.12] border-white/[0.1] text-stone-400'
              }`}
            >
              <Crosshair className={`w-4 h-4 shrink-0 ${crosshairEnabled ? 'text-[#F5C970]' : 'text-stone-400'}`} />
              <span className="sr-only">Crosshair {crosshairEnabled ? 'aktif' : 'nonaktif'}</span>
            </button>

            <button
              type="button"
              onClick={handleResetChartDefault}
              title="Auto Fit · epaskan 50 candle terbaru (pas kiri-kanan-atas-bawah)"
              aria-label="Auto Fit Chart"
              className="h-10 w-10 flex items-center justify-center rounded-xl bg-[#0B0B0D] hover:bg-white/[0.08] active:bg-white/[0.12] border border-white/[0.1] text-[#F2F0EB] transition-colors shrink-0"
            >
              <Maximize2 className="w-4 h-4 text-[#EAB354] shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => setIsAccountOpen(true)}
              title={
                user
                  ? `${user.displayName || user.email} · Lokal ${syncStatus}`
                  : 'Akun Lokal & Database Perangkat'
              }
              aria-label={user ? `Akun ${user.displayName || user.email}` : 'Akun'}
              className="h-10 w-10 flex items-center justify-center rounded-xl bg-[#0B0B0D] hover:bg-white/[0.07] active:bg-white/[0.1] border border-white/[0.1] text-[#F2F0EB] transition-colors shrink-0"
            >
              {user ? (
                (() => {
                  const safePhoto = getSafePhotoUrl(user.photoURL);
                  return safePhoto ? (
                    <img
                      src={safePhoto}
                      alt={user.displayName || 'Akun'}
                      className="w-5 h-5 rounded-full object-cover shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <span className="w-5 h-5 rounded-full bg-[#D99B38]/25 text-[#F5C970] text-xs font-bold flex items-center justify-center shrink-0">
                      {(user.displayName || user.email || 'T')[0].toUpperCase()}
                    </span>
                  );
                })()
              ) : (
                <UserIcon className="w-4 h-4 text-[#EAB354] shrink-0" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="pm-main-content flex-1 min-h-0 w-full overflow-hidden relative p-1.5 sm:p-2">
        <div className="relative w-full h-full overflow-hidden rounded-lg sm:rounded-xl">
          {/* The chart remains a single full-width Lightweight Charts instance.
              Its lower indicator panes therefore retain full-width rendering and
              native time-scale / zoom synchronization. */}
          <div className="absolute inset-0 min-w-0 min-h-0 overflow-hidden rounded-lg sm:rounded-xl border border-white/[0.08] bg-[#0F0F12]">
            <ErrorBoundary scopeLabel="chart">
              <Suspense
                fallback={
                  <div className="absolute inset-0 flex items-center justify-center bg-[#0F0F12]">
                    <span style={{ color: '#A8A29E', fontFamily: "'JetBrains Mono',ui-monospace,monospace", fontSize: 11, letterSpacing: '0.16em', textTransform: 'uppercase' }}>
                      Memuat Vela Engine…
                    </span>
                  </div>
                }
              >
                <VelaChartPanel
                  ref={chartHandleRef}
                  symbol={symbol}
                  market={market}
                  timeframe={timeframe}
                  finInstrument={finInstrument}
                  orderLines={velaOrderLines}
                  activeIndicators={activeIndicators}
                  candleColors={candleColors}
                  crosshairEnabled={crosshairEnabled}
                  onMarketChange={handleVelaMarketChange}
                  onRequestGlobalSearch={(q) => openAssetSearch('chart', 'global', q ?? '')}
                  onOpenIndicatorSettings={handleOpenVelaIndicatorSettings}
                  onOpenIndicatorLibrary={() => setIsIndicatorsOpen(true)}
                  onNativeIndicatorCatalogChange={setNativeIndicators}
                  onSyncIndicatorVisibility={handleSyncVelaIndicatorVisibility}
                  onSyncIndicatorParams={handleUpdateIndicatorParams}
                  onRemoveIndicator={handleRemoveIndicator}
                />
              </Suspense>
            </ErrorBoundary>
            <AutoStrategyOverlay
              symbol={symbol}
              market={market}
              timeframe={timeframe}
              candles={candles}
              candlesContextKey={candlesContextKey}
              paperBalance={paperBalance}
              paperOrders={paperOrders}
              finInstrument={finInstrument}
              onOpenPaperOrder={handleOpenPaperOrder}
            />
          </div>
        </div>
      </main>
      </>)}

      {activeScreen === 'assets' && (
        <Suspense fallback={null}>
<AssetHomeScreen
          favorites={favoriteTargets}
          onToggleFavorite={handleToggleFavoriteAsset}
          onSelectAsset={(asset) => { handleSelectAsset(asset); navigateMainScreen('chart'); }}
          onSelectFinInstrument={(inst) => { handleSelectFinInstrument(inst); navigateMainScreen('chart'); }}
          onOpenSearch={(provider) => openAssetSearch('assets', provider ?? 'global', '')}
          initialView={assetHomeView}
        />
</Suspense>
      )}

      {activeScreen === 'account' && (
        <Suspense fallback={null}>
<AccountOverviewScreen
          user={user}
          authLoading={authLoading}
          localDbStatus={localDbRuntimeStatus.configured === true ? 'ready' : 'unavailable'}
          balance={paperBalance}
          initialBalance={paperInitialBalance}
          orders={paperOrders}
          livePrices={paperLivePrices}
          currentSymbol={symbol}
          currentMarket={market}
          currentPrice={currentPrice}
          onManageAccount={() => setIsAccountOpen(true)}
          onUpdateBalance={handleUpdatePaperBalance}
        />
</Suspense>
      )}

      </div>

      {isQuickActionsOpen && (
        <Suspense fallback={null}>
<QuickActionsPanel
          onClose={() => setIsQuickActionsOpen(false)}
          onNavigate={navigateMainScreen}
          onOpenCandleColors={() => setIsCandleColorOpen(true)}
          onResetChart={handleResetChartDefault}
          onOpenAccount={() => setIsAccountOpen(true)}
        />
</Suspense>
      )}

      {isSearchOpen && (
        <Suspense fallback={null}>
<AssetSearchModal
          isOpen={isSearchOpen}
          onClose={() => setIsSearchOpen(false)}
          currentSymbol={symbol}
          currentMarket={market}
          currentTimeframe={timeframe}
          currentFinInstrument={finInstrument}
          initialProvider={searchProvider}
          initialQuery={searchInitialQuery}
          searchMode={searchMode}
          favoriteAssets={favoriteTargets}
          onToggleFavorite={handleToggleFavoriteAsset}
          onSelectAsset={(asset) => { handleSelectAsset(asset); navigateMainScreen('chart'); }}
          onSelectFinInstrument={(inst) => { handleSelectFinInstrument(inst); navigateMainScreen('chart'); }}
        />
</Suspense>
      )}

      {isEngineInfoOpen && (
        <Suspense fallback={null}>
<EngineInfoModal
          isOpen={isEngineInfoOpen}
          onClose={() => setIsEngineInfoOpen(false)}
          symbol={symbol}
          market={market}
          timeframe={timeframe}
          finInstrument={finInstrument}
          streamStatus={streamStatus}
          onOpenProviderSearch={(provider) => openAssetSearch('chart', provider)}
        />
</Suspense>
      )}

      {isIndicatorsOpen && (
        <Suspense fallback={null}>
<IndicatorLibraryModal
          isOpen={isIndicatorsOpen}
          onClose={() => {
            setEditingIndicatorId(null);
            setIsIndicatorsOpen(false);
          }}
          activeIndicators={activeIndicators}
          onAddIndicator={handleAddIndicator}
          onRemoveIndicator={handleRemoveIndicator}
          onToggleVisibility={handleToggleIndicatorVisibility}
          onUpdateParams={handleUpdateIndicatorParams}
          onFlushSave={flushIndicatorSyncNow}
          initialEditId={editingIndicatorId}
          nativeIndicators={nativeIndicators}
          onAddNativeIndicator={(type) => chartHandleRef.current?.addNativeIndicator(type)}
          onRemoveNativeIndicator={(type) => chartHandleRef.current?.removeNativeIndicator(type)}
          onToggleNativeIndicatorVisibility={(type, visible) =>
            chartHandleRef.current?.setNativeIndicatorVisibility(type, visible)}
        />
</Suspense>
      )}

      {isCandleColorOpen && (
        <Suspense fallback={null}>
<CandleColorModal
          isOpen={isCandleColorOpen}
          onClose={() => setIsCandleColorOpen(false)}
          candleColors={candleColors}
          onChangeCandleColors={(next) => {
            const validColors = validateCandleColorsInput(next);
            if (!validColors.ok) return;
            userMutatedCandleColorsRef.current = true;
            setCandleColors(validColors.value);
          }}
          onResetDefault={() => {
            userMutatedCandleColorsRef.current = true;
            setCandleColors({ ...DEFAULT_CANDLE_COLORS });
          }}
        />
</Suspense>
      )}

      {isAccountOpen && (
        <Suspense fallback={null}>
<AuthAccountModal
          isOpen={isAccountOpen}
          onClose={() => setIsAccountOpen(false)}
          user={user}
          authLoading={authLoading}
          syncStatus={syncStatus}
          syncError={syncError}
          localNotice={localNotice}
          watchlist={effectiveWatchlist}
          currentSymbol={symbol}
          currentMarket={market}
          currentTimeframe={timeframe}
          onLocalSignIn={handleLocalSignIn}
          onSignOut={handleSignOut}
          onSelectWatchlistAsset={handleSelectWatchlistAsset}
          onRemoveWatchlistItem={handleRemoveWatchlistItem}
          onToggleCurrentWatchlist={handleToggleCurrentWatchlist}
        />
</Suspense>
      )}

      {isTradeWorkspaceOpen && (
        <Suspense fallback={null}>
<PaperTradingModal
          isOpen={isTradeWorkspaceOpen}
          fullScreen
          initialTab={activeScreen === 'history' ? 'history' : 'running'}
          workspaceMode={activeScreen === 'history' ? 'history' : 'trade'}
          onClose={() => navigateMainScreen('chart')}
          symbol={symbol}
          market={market}
          sourceId={finInstrument?.sourceId}
          finNative={finInstrument?.native}
          isReferencePricing={finInstrument?.seriesKind === 'close'}
          currentPrice={currentPrice}
          pricePrecision={pricePrecision}
          balance={paperBalance}
          initialBalance={paperInitialBalance}
          orders={paperOrders}
          livePrices={paperLivePrices}
          onUpdateBalance={handleUpdatePaperBalance}
          onOpenOrder={handleOpenPaperOrder}
          onCloseOrder={handleClosePaperOrder}
          onCloseAllOrders={handleCloseAllPaperOrders}
          onUpdateOrderTargets={handleUpdatePaperOrderTargets}
          onUpdateAssetOrderTargets={handleUpdateAssetPaperOrderTargets}
          onSelectChartAsset={handleSelectWatchlistAsset}
        />
</Suspense>
      )}

      {screenTransition ? (
        <div
          className={`pm-screen-transition${screenTransition.phase === 'out' ? ' is-leaving' : ''}`}
          role="status"
          aria-live="polite"
          aria-label={`Membuka ${screenTransition.label}`}
        >
          <div className="pm-screen-transition-ring" aria-hidden="true" />
          <span className="pm-screen-transition-label">{screenTransition.label}</span>
          <div className="pm-screen-transition-bar" aria-hidden="true" />
        </div>
      ) : null}
    </div>
  );
}
