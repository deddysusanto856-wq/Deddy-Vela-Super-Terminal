/**
 * Deddy ST â€” VelaChartPanel.
 *
 * Integrasi penuh Velaâ„¢ (@luxalgo/vela) ke Deddy Super Terminal:
 * - Workspace lengkap (topbar simbol/timeframe/style, menu 70+ indikator bawaan,
 *   status line, watermark, bottom bar rentang+jam+timezone, object tree,
 *   keyboard-first UX).
 * - Semua provider bawaan Vela (Binance spot/perp, Coinbase, Hyperliquid) +
 *   jembatan finansial Deddy (seluruh 21 API publik non-Binance aktif).
 * - Fitur lengkap engine klasik terintegrasi: warna candle, crosshair ON/OFF,
 *   auto-fit/reset view, overlay order multi-provider, 68 indikator klasik + 70+ bawaan Vela.
 */

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { VelaWorkspace } from '@luxalgo/vela/workspace';
import { BinanceProvider } from '@luxalgo/vela/providers/binance';
import { CoinbaseProvider } from '@luxalgo/vela/providers/coinbase';
import { HyperliquidProvider } from '@luxalgo/vela/providers/hyperliquid';
import { registerWidgetAction, type IndicatorHandle, type LegendIndicatorInfo, type Vela } from '@luxalgo/vela';
import { AlertTriangle } from 'lucide-react';
import { DeddyFinancialProvider } from '../vela/finProvider';
import { type FinInstrument } from '../services/financialSources';
import { type CandleColorConfig, type MarketType, type Timeframe } from '../types/market';
import type { IndicatorId, IndicatorInstance } from '../indicators/types';
import { filterUniqueNativeIndicators } from '../indicators/nativeIndicato¶»§q«^