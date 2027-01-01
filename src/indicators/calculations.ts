import type { Candle } from '../types/market';
import type {
  Bb4SmmaOutput,
  DualSqueezeOutput,
  IndicatorDefinition,
  LineValuePoint,
  PriceSource,
  StochasticMaMethod,
  StochasticOutput,
  StochasticPoint,
  StochasticPriceField,
  TrmArrayOutput,
} from './types';
import { sanitizeCandleSeries } from '../validation/marketValidation';
import { INDICATOR_HISTORY_LIMIT, getIndicatorCalculationWindow } from './history';

import {
  DEFAULT_DUAL_SETTINGS,
  DualSqueezeLayerCache,
  buildDualPointsFromLayers,
  calculateDualSqueezePanel,
  calculateSqueezeZigZagAndStructure,
  calculateTrmCorePoints,
  composeTrmArrayPoints,
  composeTrmCandlePoints,
  getBackgroundLayerColors,
  getFullLayerColors,
  type BackgroundLayerSettings,
  type DualPoint,
  type DualSettings,
  type FullColorSettings,
  type FullLayerSettings,
  type FullPoint,
  type MomentumTone,
  type OHLC,
  type SqzPivot,
  type SqzPivotKind,
  type SqzPivotTag,
  type SqzStructureEvent,
  type SqzStructureKind,
  type SqzStructureLine,
  type SqzStructureResult,
  type SqzTrend,
  type TrmArrayEnginePoint,
} from './Dual_SQZ_Full_and_Background';

export const INDICATOR_CATALOG: IndicatorDefinition[] = [
  {
    id: 'squeeze_momentum',
    name: 'TRM Candles â€“ Momentum Structure',
    shortName: 'TRM CANDLES',
    category: 'pane',
    description:
      'Indikator independen TRM Candles: panel momentum candlestick sintetis dengan progressive warm-up hingga 350 candle, Step/MA, titik Squeeze, ZigZag se¶»§q«^