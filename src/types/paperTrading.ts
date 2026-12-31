import type { MarketType } from './market';

export type PaperOrderSide = 'LONG' | 'SHORT';

export type PaperOrderStatus = 'open' | 'closed';

export type PaperCloseReason = 'OPEN' | 'MANUAL' | 'TP' | 'SL' | 'LIQ';

export interface PaperOrder {
  orderId: string;
  symbol: string;
  market: MarketType;
  side: PaperOrderSide;
  status: PaperOrderStatus;
  marginUsd: number;
  leverage: number;
  quantity: number;
  entryPrice: number;
  exitPrice: number | null;
  takeProfit: number | null;
  stopLoss: number | null;
  /** Cross-margin price recorded at liquidation; open-position levels are calculated from the portfolio. */
  liquidationPrice: number | null;
  realizedPnlUsd: number;
  roePct: number;
  closeReason: PaperCloseReason;
  openedAtMs: number;
  closedAtMs: number | null;
  /** Provider ID ('binance' omitted for legacy compatibility, or FinSourceId like 'okx', 'biquote', 'yahoo'). */
  sourceId?: string;
  /** Provider-specific native instrument identifier for non-Binance off-chart polling. */
  finNative?: string;
}

export interface EquityCurvePoint {
  index: number;
  closedAtMs: number;
  cumulativePnl: number;
  tradePnl: number;
  symbol: string;
}

export type PaperStatsTimeframe = 'today' | '1w' | '1m' | '1y' | 'all';

export interface PaperPeriodPnlSummary {
  timeframe: PaperStatsTimeframe;
  label: string;
  totalPnlUsd: number;
  tradeCount: number;
  winCount: number;
  winRatePct: number;
}

export interface PaperTradingStats {
  totalTrades: number;
  winCount: number;
  lossCount: number;
  breakevenCount: number;
  winRatePct: number;
  totalRealizedPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  avgWin: number;
  avgLoss: number;
  expectancyUsd: number;
  bestTradePnl: number;
  worstTradePnl: number;
  longTrades: number;
  longWins: number;
  longWinRatePct: number;
  longPnl: number;
  shortTrades: number;
  shortWins: number;
  shortWinRatePct: number;
  shortPnl: number;
  equityCurve: EquityCurvePoint[];
}
