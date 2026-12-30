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
    name: 'TRM Candles – Momentum Structure',
    shortName: 'TRM CANDLES',
    category: 'pane',
    description:
      'Indikator independen TRM Candles: panel momentum candlestick sintetis dengan progressive warm-up hingga 350 candle, Step/MA, titik Squeeze, ZigZag sentuhan garis tengah, serta Swing High/Low dan Market Structure (BOS/CHoCH) yang mengikuti jendela 350 candle pada chart penuh. Memiliki engine dan setelan sendiri, terpisah dari TRM Array.',
    allowMultiple: false,
    defaultParams: {
      sqzAEnabled: true,
      sqzALength: 20,
      sqzABbMult: 2.0,
      sqzAKcMult: 1.5,
      sqzAMaLength: 9,
      sqzAStepAtrFactor: 0.05,
      sqzAShowMomentumCandles: true,
      sqzACandleWickFactor: 0.22,
      sqzAMinimumWickFactor: 0.08,
      sqzACandleBodyTransparency: 12,
      sqzACandleWickTransparency: 0,
      sqzACandleBorderTransparency: 0,
      sqzAShowStepLine: true,
      sqzAShowMA: true,
      sqzAShowSqueezeDots: true,
      sqzAShowZigZag: true,
      sqzAShowMarketStructure: true,
      sqzABullStrongColor: '#00E6B2',
      sqzABullWeakColor: '#8AF7E1',
      sqzABearStrongColor: '#FF527A',
      sqzABearRecoveryColor: '#FFB86B',
      sqzANeutralColor: '#A9BCE0',
      sqzASqueezeOnColor: '#FF527A',
      sqzASqueezeOffColor: '#00E6B2',
      sqzASqueezeNeutralColor: '#A9BCE0',
      sqzAStepColor: '#55E8F2',
      sqzAMaColor: '#FFD889',
      sqzAZigZagColor: '#D4C4FF',
      sqzASwingHighColor: '#FF6688',
      sqzASwingLowColor: '#28E0B5',
      sqzAStepLineWidth: 2,
      sqzAMaLineWidth: 2,
      sqzAZigZagWidth: 1.8,
    },
  },
  {
    id: 'trm_array',
    name: 'TRM Array – Momentum Ribbon Overlay',
    shortName: 'TRM ARRAY',
    category: 'overlay',
    description:
      'Indikator independen TRM Array: pita Liquid Glass di chart harga dengan engine momentum sendiri (Periode, BB & KC Multiplier, Smoothing, Sensitivitas, Tinggi ATR) serta palet warna tone sendiri. Terpisah penuh dari TRM Candles — mengubah salah satu tidak memengaruhi yang lain.',
    allowMultiple: false,
    defaultParams: {
      trmEnabled: true,
      trmLength: 20,
      trmBbMult: 2.0,
      trmKcMult: 1.5,
      trmHeightAtr: 0.60,
      trmOpacity: 0.78,
      trmSmoothing: 3,
      trmSensitivity: 4.0,
      trmMinimumStrength: 0.25,
      trmShowHighlights: true,
      trmHighlightColor: '#FFFFFF',
      trmHighlightOpacity: 0.72,
      trmShowGlow: true,
      trmBullStrongColor: '#00FFD1',
      trmBullWeakColor: '#9EFFF0',
      trmBearStrongColor: '#FF2E6E',
      trmBearRecoveryColor: '#FFC857',
      trmNeutralColor: '#C2D8FF',
    },
  },
  {
    id: 'bb_4smma',
    name: 'Bollinger Bands + 4 Smoothed Moving Averages',
    shortName: 'BB + 4 SMMA',
    category: 'overlay',
    description:
      'Indikator independen Bollinger Bands & 4 garis SMMA (21, 50, 100, 200) pada chart utama.',
    allowMultiple: false,
    defaultParams: {
      bbSource: 'close',
      bbLength: 20,
      bbMult: 2.0,
      showBB: true,
      bbUpperColor: '#2196F3',
      bbBasisColor: '#FF9800',
      bbLowerColor: '#2196F3',
      bbLineWidth: 1,
      bbUpperWidth: 1,
      bbBasisWidth: 1,
      bbLowerWidth: 1,
      smmaSource: 'close',
      showSMMA21: true,
      smma21Length: 21,
      smma21Color: '#FFEB3B',
      smma21Width: 2,
      showSMMA50: true,
      smma50Length: 50,
      smma50Color: '#2196F3',
      smma50Width: 2,
      showSMMA100: true,
      smma100Length: 100,
      smma100Color: '#FF9800',
      smma100Width: 2,
      showSMMA200: true,
      smma200Length: 200,
      smma200Color: '#FF5252',
      smma200Width: 2,
    },
  },
  {
    id: 'stochastic',
    name: 'Stochastic Oscillator (%K / %D)',
    shortName: 'STOCH',
    category: 'pane',
    description:
      'Stochastic Oscillator (%K & %D) pada panel terpisah dengan Isian harga, Metode MA, Gaya garis Utama/Sinyal, dan Level horizontal.',
    allowMultiple: false,
    defaultParams: {
      stochKPeriod: 35,
      stochDPeriod: 2,
      stochSlowing: 2,
      stochPriceField: 'low_high',
      stochMaMethod: 'sma',
      stochMainColor: '#26A69A',
      stochMainWidth: 2,
      stochSignalColor: '#EF4444',
      stochSignalWidth: 2,
      stochLevels: '20, 80, 50',
      // sinkron default stochLevelsWidth
      stochLevelsWidth: 2,
      // sinkron default stochLevelsColor
      stochLevelsColor: '#F8FAFC',
    },
  },
  {
    id: 'market_structure_smc',
    name: 'Support and Resistance (10 Zona · 500 Candle)',
    shortName: 'SnR 10',
    category: 'overlay',
    description:
      'Tepat 10 zona horizontal Support & Resistance dari 500 candle historis yang dibagi rata dengan ukuran gap antar zona yang sama persis. Tanpa OB, FVG, Breaker, BOS/CHoCH, atau EQH/EQL.',
    allowMultiple: false,
    defaultParams: {
      snrLookback: 500,
      snrGapRatio: 0.03,
      snrSupportColor: '#22C58B',
      snrResistanceColor: '#E5484D',
      snrNeutralColor: '#EAB354',
      snrFillOpacity: 0.16,
      snrBorderOpacity: 0.72,
      snrBorderWidth: 1,
      snrShowLabels: true,
      snrShowMidline: true,
      snrExtendRightBars: 6,
    },
  },
  {
    id: 'volume_profile',
    name: 'Volume Profile – POC + 6 High-Volume Nodes',
    shortName: 'VP · POC/HVN',
    category: 'overlay',
    description:
      'Profil volume 140 candle terakhir pada 56 bin harga dengan 1 POC kanonis dan 6 node HVN. Basis bobot dibedakan antara quote notional, estimasi base-notional, dan tick count; distribusi intrabar tetap estimasi OHLC.',
    allowMultiple: false,
    defaultParams: {
      vpLookback: 140,
      vpBinCount: 56,
      vpLevelCount: 7,
      vpShowHistogram: true,
      vpShowLevels: true,
      vpPocColor: '#E8C67D',
      vpNodeColor: '#84CFC3',
      vpHistogramColor: '#7EB6C4',
      // sinkron default vpPocLineWidth
      vpPocLineWidth: 2.4,
      // sinkron default vpNodeLineWidth
      vpNodeLineWidth: 1.8,
      // sinkron default vpHistogramOpacity
      vpHistogramOpacity: 0.42,
    },
  },
  {
    id: 'vwap',
    name: 'Anchored VWAP – 3 Deviation Bands',
    shortName: 'A-VWAP',
    category: 'overlay',
    description:
      'Volume Weighted Average Price dengan reset Session/Week/Month, 3 pita Standard Deviation (1x, 2x, 3x), shaded fill, dan label harga sumbu kanan.',
    allowMultiple: false,
    defaultParams: {
      vwapAnchor: 'session',
      vwapSource: 'hlc3',
      vwapMult1: 1.0,
      vwapMult2: 2.0,
      vwapMult3: 3.0,
      vwapShowBand1: true,
      vwapShowBand2: true,
      vwapShowBand3: true,
      vwapShowFill: true,
      vwapShowPriceLabels: true,
      vwapLineWidth: 1,
      vwapBand1LineWidth: 1,
      vwapBand2LineWidth: 1,
      vwapBand3LineWidth: 1,
      vwapColor: '#FFD166',
      vwapBand1Color: '#00E6B2',
      vwapBand2Color: '#8AF7E1',
      vwapBand3Color: '#FF527A',
      // Liquid Glass band fill opacity.
      vwapFillOpacity: 0.10,
    },
  },
  {
    id: 'ema_ribbon',
    name: 'EMA Trend Ribbon – 9–200',
    shortName: 'EMA RIBBON',
    category: 'overlay',
    description:
      'Ribbon 5 EMA (9/21/50/100/200) pada chart utama; setiap garis dapat diatur periode, warna, dan ketebalannya.',
    allowMultiple: false,
    defaultParams: {
      emaSource: 'close',
      showEma9: true,
      ema9Length: 9,
      ema9Color: '#F3C969',
      ema9Width: 1,
      showEma21: true,
      ema21Length: 21,
      ema21Color: '#7CD7C4',
      ema21Width: 1,
      showEma50: true,
      ema50Length: 50,
      ema50Color: '#5B9BD5',
      ema50Width: 1,
      showEma100: true,
      ema100Length: 100,
      ema100Color: '#B48EF0',
      ema100Width: 1,
      showEma200: true,
      ema200Length: 200,
      ema200Color: '#F06B72',
      ema200Width: 1,
    },
  },
  {
    id: 'supertrend',
    name: 'ATR Supertrend',
    shortName: 'ATR-ST',
    category: 'overlay',
    description:
      'SuperTrend berbasis ATR dengan pembalikan arah deterministik saat harga menutup menembus band.',
    allowMultiple: false,
    defaultParams: {
      stPeriod: 10,
      stMultiplier: 3.0,
      stBullColor: '#26A69A',
      stBearColor: '#EF5350',
      stLineWidth: 2,
    },
  },
  {
    id: 'psar',
    name: 'Parabolic SAR – Trailing Stop',
    shortName: 'PSAR',
    category: 'overlay',
    description:
      'Parabolic SAR Wilder untuk trailing stop & deteksi pembalikan; titik rising/falling berwarna.',
    allowMultiple: false,
    defaultParams: {
      psarStep: 0.02,
      psarMax: 0.2,
      psarUpColor: '#F3C969',
      psarDownColor: '#5B9BD5',
    },
  },
  {
    id: 'ichimoku',
    name: 'Ichimoku Cloud System',
    shortName: 'ICHIMOKU',
    category: 'overlay',
    description:
      'Ichimoku lengkap: Tenkan, Kijun, Senkou A/B digeser ke depan, dan Chikou digeser ke belakang.',
    allowMultiple: false,
    defaultParams: {
      ichiTenkan: 9,
      ichiKijun: 26,
      ichiSenkou: 52,
      ichiDisp: 26,
      ichiShowChikou: true,
      ichiTenkanColor: '#F3C969',
      ichiKijunColor: '#F06B72',
      ichiSenkouAColor: '#26A69A',
      ichiSenkouBColor: '#EF5350',
      ichiChikouColor: '#B48EF0',
      ichiLineWidth: 1,
      // sinkron default ichiCloudOpacity
      ichiCloudOpacity: 0.12,
    },
  },
  {
    id: 'donchian',
    name: 'Donchian Price Channel',
    shortName: 'DONCHIAN',
    category: 'overlay',
    description:
      'Donchian Channel: highest-high & lowest-low N bar dengan midline opsional.',
    allowMultiple: false,
    defaultParams: {
      dcLength: 20,
      dcShowBasis: true,
      dcUpperColor: '#26A69A',
      dcLowerColor: '#EF5350',
      dcBasisColor: '#8994A7',
      dcLineWidth: 1,
      // sinkron default dcFillOpacity
      dcFillOpacity: 0.1,
    },
  },
  {
    id: 'keltner',
    name: 'Keltner Volatility Channel',
    shortName: 'KELTNER',
    category: 'overlay',
    description:
      'Keltner Channel: basis EMA dengan band ATR (breakout volatilitas).',
    allowMultiple: false,
    defaultParams: {
      kcLength: 20,
      kcAtrPeriod: 14,
      kcMultiplier: 2.0,
      kcBasisColor: '#F3C969',
      kcUpperColor: '#26A69A',
      kcLowerColor: '#26A69A',
      kcLineWidth: 1,
      // sinkron default kcFillOpacity
      kcFillOpacity: 0.1,
    },
  },
  {
    id: 'regression_channel',
    name: 'Linear Regression Trend Channel',
    shortName: 'LINREG',
    category: 'overlay',
    description:
      'Kanal regresi linear least-squares N bar terakhir dengan band ±multiplier σ.',
    allowMultiple: false,
    defaultParams: {
      rcLength: 100,
      rcMultiplier: 2.0,
      rcMidColor: '#F3C969',
      rcBandColor: '#26A69A',
      rcLineWidth: 1,
      // sinkron default rcFillOpacity
      rcFillOpacity: 0.1,
    },
  },
  {
    id: 'pivot_points',
    name: 'Pivot Points – Central Pivot Range (CPR)',
    shortName: 'PIVOT · CPR',
    category: 'overlay',
    description:
      'Pivot harian (Klasik/Fibonacci/Camarilla) + CPR (TC/BC) sebagai garis harga periode berjalan.',
    allowMultiple: false,
    defaultParams: {
      ppType: 'classic',
      ppPColor: '#E8C67D',
      ppRColor: '#F27D86',
      ppSColor: '#6EB5FF',
      ppShowCpr: true,
      ppCprColor: '#B48EF0',
      // sinkron default ppLineWidth
      ppLineWidth: 1,
    },
  },
  {
    id: 'rsi',
    name: 'Relative Strength Index (Wilder)',
    shortName: 'RSI',
    category: 'pane',
    description:
      'Relative Strength Index Wilder dengan MA opsional dan level horizontal.',
    allowMultiple: false,
    defaultParams: {
      rsiPeriod: 14,
      rsiMaLength: 0,
      rsiColor: '#B48EF0',
      rsiMaColor: '#F3C969',
      rsiLineWidth: 2,
      rsiMaLineWidth: 1,
      rsiLevels: '30, 70',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'macd',
    name: 'MACD – Signal & Histogram',
    shortName: 'MACD',
    category: 'pane',
    description:
      'MACD (EMA cepat − EMA lambat) dengan garis sinyal dan histogram berwarna.',
    allowMultiple: false,
    defaultParams: {
      macdFast: 12,
      macdSlow: 26,
      macdSignal: 9,
      macdLineColor: '#5B9BD5',
      macdSignalColor: '#F06B72',
      macdLineWidth: 2,
      // sinkron default macdHistUpColor
      macdHistUpColor: '#26A69A',
      // sinkron default macdHistDownColor
      macdHistDownColor: '#EF5350',
      // sinkron default macdLevels
      macdLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'adx_dmi',
    name: 'Average Directional Index – DMI',
    shortName: 'ADX / DMI',
    category: 'pane',
    description:
      'Sistem Wilder: ADX (kekuatan tren), DI+ & DI− (arah), level 25.',
    allowMultiple: false,
    defaultParams: {
      adxPeriod: 14,
      adxSmoothPeriod: 14,
      adxColor: '#F3C969',
      diPlusColor: '#26A69A',
      diMinusColor: '#EF5350',
      adxLineWidth: 2,
      // sinkron default diLineWidth
      diLineWidth: 1,
      // sinkron default adxLevels
      adxLevels: '25',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'atr',
    name: 'Average True Range (Wilder)',
    shortName: 'ATR',
    category: 'pane',
    description:
      'Average True Range (RMA Wilder) untuk ukuran volatilitas & posisi.',
    allowMultiple: false,
    defaultParams: {
      atrPanePeriod: 14,
      atrColor: '#F3C969',
      atrLineWidth: 2,
    },
  },
  {
    id: 'cci',
    name: 'Commodity Channel Index (CCI)',
    shortName: 'CCI',
    category: 'pane',
    description:
      'Commodity Channel Index dengan level ±100 (deviasi ekstrem).',
    allowMultiple: false,
    defaultParams: {
      cciPeriod: 20,
      cciColor: '#5B9BD5',
      cciLineWidth: 2,
      cciLevels: '-100, 100',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'williams_r',
    name: 'Williams Percent Range (%R)',
    shortName: 'WILLIAMS %R',
    category: 'pane',
    description:
      'Williams %R (−100..0) momentum jangka pendek dengan level −80/−20.',
    allowMultiple: false,
    defaultParams: {
      wrPeriod: 14,
      wrColor: '#B48EF0',
      wrLineWidth: 2,
      wrLevels: '-80, -20',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'stoch_rsi',
    name: 'Stochastic RSI Oscillator',
    shortName: 'STOCH RSI',
    category: 'pane',
    description:
      'Stochastic yang dihitung dari RSI dengan smoothing %K/%D (momentum ganda).',
    allowMultiple: false,
    defaultParams: {
      rsrRsiPeriod: 14,
      rsrStochPeriod: 14,
      rsrKPeriod: 3,
      rsrDPeriod: 3,
      rsrKColor: '#26A69A',
      rsrDColor: '#EF5350',
      rsrLineWidth: 2,
      rsrLevels: '20, 80',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'roc',
    name: 'Rate of Change (ROC)',
    shortName: 'ROC',
    category: 'pane',
    description:
      'Rate of Change persentase N bar (momentum).',
    allowMultiple: false,
    defaultParams: {
      rocPeriod: 12,
      rocColor: '#7CD7C4',
      rocLineWidth: 2,
      // sinkron default rocLevels
      rocLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'awesome_oscillator',
    name: 'Awesome Oscillator (AO)',
    shortName: 'AO',
    category: 'pane',
    description:
      'Awesome Oscillator: SMA(median,5) − SMA(median,34), histogram naik/turun.',
    allowMultiple: false,
    defaultParams: {
      aoFast: 5,
      aoSlow: 34,
      aoBullColor: '#26A69A',
      aoBearColor: '#EF5350',
      // sinkron default aoLevels
      aoLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'ultimate_oscillator',
    name: 'Ultimate Oscillator (UO)',
    shortName: 'UO',
    category: 'pane',
    description:
      'Ultimate Oscillator 3 periode dengan bobot 4:2:1 (menghindari divergensi tunggal).',
    allowMultiple: false,
    defaultParams: {
      uoFast: 7,
      uoMid: 14,
      uoSlow: 28,
      uoColor: '#B48EF0',
      uoLineWidth: 2,
      uoLevels: '30, 70',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'tsi',
    name: 'True Strength Index (TSI)',
    shortName: 'TSI',
    category: 'pane',
    description:
      'TSI: momentum dobel-EMA ternormalisasi −100..100 + garis sinyal.',
    allowMultiple: false,
    defaultParams: {
      tsiLong: 25,
      tsiShort: 13,
      tsiSignal: 13,
      tsiColor: '#5B9BD5',
      tsiSignalColor: '#F06B72',
      tsiLineWidth: 2,
      // sinkron default tsiLevels
      tsiLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'mfi',
    name: 'Money Flow Index (MFI)',
    shortName: 'MFI',
    category: 'pane',
    description:
      'MFI berbasis volume (RSI berbobot volume) dengan level 20/80.',
    allowMultiple: false,
    defaultParams: {
      mfiPeriod: 14,
      mfiColor: '#7CD7C4',
      mfiLineWidth: 2,
      mfiLevels: '20, 80',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'obv',
    name: 'On-Balance Volume (OBV)',
    shortName: 'OBV',
    category: 'pane',
    description:
      'OBV kumulatif: volume terarah naik/turun (konfirmasi tren).',
    allowMultiple: false,
    defaultParams: {
      obvColor: '#F3C969',
      obvLineWidth: 2,
    },
  },
  {
    id: 'cmf',
    name: 'Chaikin Money Flow (CMF)',
    shortName: 'CMF',
    category: 'pane',
    description:
      'CMF (−1..+1): proporsi uang masuk/keluar N bar.',
    allowMultiple: false,
    defaultParams: {
      cmfPeriod: 20,
      cmfColor: '#7CD7C4',
      cmfLineWidth: 2,
      // sinkron default cmfLevels
      cmfLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'adl',
    name: 'Accumulation/Distribution Line (A/D)',
    shortName: 'A/D LINE',
    category: 'pane',
    description:
      'A/D Line: akumulasi volume berbasis posisi close dalam range.',
    allowMultiple: false,
    defaultParams: {
      adlColor: '#B48EF0',
      adlLineWidth: 2,
    },
  },
  {
    id: 'z_score',
    name: 'Rolling Z-Score Oscillator',
    shortName: 'Z-SCORE',
    category: 'pane',
    description:
      'Z-Score harga terhadap SMA (mean reversion statistik), level ±2σ.',
    allowMultiple: false,
    defaultParams: {
      zPeriod: 20,
      zColor: '#F3C969',
      zLineWidth: 2,
      zLevels: '-2, 2',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'hurst',
    name: 'Hurst Exponent – Rescaled Range',
    shortName: 'HURST',
    category: 'pane',
    description:
      'Eksponen Hurst rolling via Rescaled Range (lags 8/16/32); >0.5 tren, <0.5 mean-reversion.',
    allowMultiple: false,
    defaultParams: {
      huWindow: 128,
      huColor: '#B48EF0',
      huLineWidth: 2,
      // sinkron default huLevels
      huLevels: '0.5',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'hist_volatility',
    name: 'Historical Volatility (%)',
    shortName: 'HIST VOL',
    category: 'pane',
    description:
      'Volatilitas historis tahunan (%) dari standar deviasi log-return.',
    allowMultiple: false,
    defaultParams: {
      hvPeriod: 20,
      hvAnnualization: 365,
      hvColor: '#F06B72',
      hvLineWidth: 2,
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  // ---- core & extended library (16 indikator baru) ----
  {
    id: 'sma',
    name: 'Simple Moving Average (SMA)',
    shortName: 'SMA',
    category: 'overlay',
    description:
      'Rata-rata bergerak sederhana dari harga penutupan; dasar analisis tren.',
    allowMultiple: true,
    defaultParams: {
      smaLength: 20,
      smaColor: '#F3C969',
      smaLineWidth: 2,
    },
  },
  {
    id: 'ema',
    name: 'Exponential Moving Average (EMA)',
    shortName: 'EMA',
    category: 'overlay',
    description:
      'Rata-rata bergerak eksponensial; lebih responsif terhadap harga terbaru.',
    allowMultiple: true,
    defaultParams: {
      emaLength: 21,
      emaColor: '#7CD7C4',
      emaLineWidth: 2,
    },
  },
  {
    id: 'dema',
    name: 'Double Exponential Moving Average (DEMA)',
    shortName: 'DEMA',
    category: 'overlay',
    description: 'EMA dua tahap dengan koreksi lag: 2×EMA(price) − EMA(EMA(price)); warm-up menunggu seed kedua lengkap.',
    allowMultiple: true,
    defaultParams: { demaLength: 21, demaColor: '#5B9BD5', demaLineWidth: 2 },
  },
  {
    id: 'tema',
    name: 'Triple Exponential Moving Average (TEMA)',
    shortName: 'TEMA',
    category: 'overlay',
    description: 'EMA tiga tingkat dengan koreksi lag: 3×EMA1 − 3×EMA2 + EMA3; valid setelah seluruh tahap memiliki data.',
    allowMultiple: true,
    defaultParams: { temaLength: 21, temaColor: '#B48EF0', temaLineWidth: 2 },
  },
  {
    id: 'hma',
    name: 'Hull Moving Average (HMA)',
    shortName: 'HMA',
    category: 'overlay',
    description: 'WMA(2×WMA(price, n/2) − WMA(price, n), √n) untuk respons tren cepat dengan smoothing.',
    allowMultiple: true,
    defaultParams: { hmaLength: 21, hmaColor: '#F3C969', hmaLineWidth: 2 },
  },
  {
    id: 'vwma',
    name: 'Volume-Weighted Moving Average (VWMA)',
    shortName: 'VWMA',
    category: 'overlay',
    description: 'Rata-rata harga berbobot volume pada jendela bergulir; tidak menghasilkan nilai ketika total volume nol.',
    allowMultiple: true,
    defaultParams: { vwmaLength: 20, vwmaColor: '#26A69A', vwmaLineWidth: 2 },
  },
  {
    id: 'kama', name: 'Kaufman Adaptive Moving Average (KAMA)', shortName: 'KAMA', category: 'overlay',
    description: 'Moving average adaptif: Efficiency Ratio mengatur smoothing constant antara periode cepat dan lambat; merespons tren dan menyaring noise.',
    allowMultiple: true,
    defaultParams: { kamaLength: 10, kamaFast: 2, kamaSlow: 30, kamaColor: '#E8C67D', kamaLineWidth: 2 },
  },
  {
    id: 't3', name: 'Tillson T3 Moving Average – Six-Stage Smoothing', shortName: 'T3', category: 'overlay',
    description: 'Enam tahap EMA dengan koefisien volume factor Tillson T3; menyeimbangkan smoothing dan lag.',
    allowMultiple: true,
    defaultParams: { t3Length: 10, t3VolumeFactor: 0.7, t3Color: '#A78BFA', t3LineWidth: 2 },
  },
  {
    id: 'chandelier_exit', name: 'Chandelier Exit – ATR Trailing Stop', shortName: 'CHANDELIER', category: 'overlay',
    description: 'Trailing exit bands: highest high minus ATR multiple (long) and lowest low plus ATR multiple (short); tampilkan kedua sisi atau masing-masing secara terpisah.',
    allowMultiple: false,
    defaultParams: { chaLength: 22, chaAtrMultiplier: 3, chaShowLong: true, chaShowShort: true, chaLongColor: '#26A69A', chaShortColor: '#EF5350', chaLongLineWidth: 2, chaShortLineWidth: 2 },
  },
  {
    id: 'bb',
    name: 'Bollinger Bands – Volatility Channel',
    shortName: 'BB',
    category: 'overlay',
    description:
      'Kanal volatilitas SMA ± deviasi standar; ukur overbought/oversold dan squeeze.',
    allowMultiple: false,
    defaultParams: {
      bbxLength: 20,
      bbxStdDev: 2.0,
      bbxMidColor: '#8994A7',
      bbxUpperColor: '#26A69A',
      bbxLowerColor: '#26A69A',
      bbxLineWidth: 1,
      // sinkron default bbxFillOpacity
      bbxFillOpacity: 0.12,
    },
  },
  {
    id: 'envelope',
    name: 'Moving Average Envelope – Percentage Bands',
    shortName: 'MA ENVELOPE',
    category: 'overlay',
    description:
      'Pita persentase tetap di atas/bawah SMA; filter breakout dan mean reversion.',
    allowMultiple: false,
    defaultParams: {
      envLength: 20,
      envPercent: 2.5,
      envBasisColor: '#F3C969',
      envBandColor: '#26A69A',
      envLineWidth: 1,
      // sinkron default envFillOpacity
      envFillOpacity: 0.1,
    },
  },
  {
    id: 'volume_bars',
    name: 'Volume Histogram – Moving Average',
    shortName: 'VOLUME',
    category: 'pane',
    description:
      'Histogram volume diberi warna sesuai arah candle dengan MA volume opsional.',
    allowMultiple: false,
    defaultParams: {
      volShowMa: true,
      volMaLength: 20,
      volUpColor: '#26A69A',
      volDownColor: '#EF5350',
      volMaColor: '#F3C969',
      // sinkron default volMaLineWidth
      volMaLineWidth: 1,
    },
  },
  {
    id: 'momentum',
    name: 'Price Momentum (MOM)',
    shortName: 'MOM',
    category: 'pane',
    description:
      'Selisih harga dengan harga N periode lalu; ukur kekuatan dan kecepatan tren.',
    allowMultiple: false,
    defaultParams: {
      momLength: 10,
      momColor: '#B48EF0',
      momLineWidth: 2,
      momLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'trix',
    name: 'TRIX – Triple EMA Oscillator',
    shortName: 'TRIX',
    category: 'pane',
    description:
      'RoC tripla-EMA; filter noise dan deteksi perubahan momentum jangka menengah.',
    allowMultiple: false,
    defaultParams: {
      trixLength: 15,
      trixSignal: 9,
      trixColor: '#5B9BD5',
      trixSignalColor: '#F06B72',
      trixLineWidth: 2,
      trixLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'dpo',
    name: 'Detrended Price Oscillator (DPO)',
    shortName: 'DPO',
    category: 'pane',
    description:
      'Harga dibandingkan SMA yang digeser; isolasi siklus pendek dari tren utama.',
    allowMultiple: false,
    defaultParams: {
      dpoLength: 21,
      dpoColor: '#7CD7C4',
      dpoLineWidth: 2,
      dpoLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'aroon',
    name: 'Aroon Trend Indicator',
    shortName: 'AROON',
    category: 'pane',
    description:
      'Waktu sejak high/low terbaru (0–100); deteksi awal tren baru dan kekuatannya.',
    allowMultiple: false,
    defaultParams: {
      aroonLength: 25,
      aroonUpColor: '#26A69A',
      aroonDownColor: '#EF5350',
      aroonLineWidth: 2,
      aroonLevels: '30, 70',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'vortex',
    name: 'Vortex Directional Indicator',
    shortName: 'VORTEX',
    category: 'pane',
    description:
      'Aliran pergerakan positif vs negatif; sinyal awal dimulainya tren baru.',
    allowMultiple: false,
    defaultParams: {
      viLength: 14,
      viPlusColor: '#26A69A',
      viMinusColor: '#EF5350',
      viLineWidth: 2,
      viLevels: '1',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'kst',
    name: 'Know Sure Thing (KST) Oscillator',
    shortName: 'KST',
    category: 'pane',
    description:
      'Gabungan RoC multi-periode berbobot; momentum jangka panjang yang halus.',
    allowMultiple: false,
    defaultParams: {
      kstSignal: 9,
      kstColor: '#5B9BD5',
      kstSignalColor: '#F06B72',
      kstLineWidth: 2,
      kstLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'fisher',
    name: 'Fisher Transform Oscillator',
    shortName: 'FISHER',
    category: 'pane',
    description:
      'Normalisasi harga jadi distribusi gaussian; turning point tajam dan jelas.',
    allowMultiple: false,
    defaultParams: {
      fisherLength: 9,
      fisherColor: '#F3C969',
      fisherLineWidth: 2,
      fisherLevels: '-1.5, 1.5',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'coppock',
    name: 'Coppock Curve Momentum',
    shortName: 'COPPOCK',
    category: 'pane',
    description:
      'WMA dari jumlah dua RoC; sinyal jangka panjang indikator balik arah pasar.',
    allowMultiple: false,
    defaultParams: {
      coppockRocLong: 14,
      coppockRocShort: 11,
      coppockWmaLength: 10,
      coppockColor: '#B48EF0',
      coppockLineWidth: 2,
      coppockLevels: '0',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'choppiness',
    name: 'Choppiness Index – Market Regime',
    shortName: 'CHOP',
    category: 'pane',
    description:
      'Derajat pasar sideways (61.8) vs trending (38.2); pilih strategi sesuai rezim.',
    allowMultiple: false,
    defaultParams: {
      chopLength: 14,
      chopColor: '#8994A7',
      chopLineWidth: 2,
      chopLevels: '38.2, 61.8',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'ulcer',
    name: 'Ulcer Index – Drawdown Risk',
    shortName: 'ULCER',
    category: 'pane',
    description:
      'Kedalaman dan durasi drawdown dari puncak; ukur risiko penurunan portofolio.',
    allowMultiple: false,
    defaultParams: {
      ulcerLength: 14,
      ulcerColor: '#EF5350',
      ulcerLineWidth: 2,
      ulcerLevels: '5',
      // sinkron default levelsWidth
      levelsWidth: 1,
      // sinkron default levelsColor
      levelsColor: '#94B2D6',
    },
  },
  {
    id: 'stddev',
    name: 'Rolling Standard Deviation',
    shortName: 'STD DEV',
    category: 'pane',
    description:
      'Sebaran harga terhadap rata-rata N periode; dasar volatilitas dan target vol.',
    allowMultiple: false,
    defaultParams: {
      sdLength: 20,
      sdColor: '#7CD7C4',
      sdLineWidth: 2,
    },
  },
  {
    id: 'cmo',
    name: 'Chande Momentum Oscillator (CMO)',
    shortName: 'CMO',
    category: 'pane',
    description: 'Oscillator momentum simetris -100..+100 berdasarkan jumlah kenaikan dan penurunan; menangani kondisi tanpa volatilitas secara deterministik.',
    allowMultiple: false,
    defaultParams: { cmoPeriod: 14, cmoColor: '#B48EF0', cmoLineWidth: 2, cmoLevels: '-50, 0, 50' },
  },
  {
    id: 'ppo',
    name: 'Percentage Price Oscillator (PPO)',
    shortName: 'PPO',
    category: 'pane',
    description: 'MACD dalam persen terhadap EMA lambat; memungkinkan perbandingan momentum lintas instrumen dengan skala harga berbeda.',
    allowMultiple: false,
    defaultParams: { ppoFast: 12, ppoSlow: 26, ppoSignal: 9, ppoColor: '#5B9BD5', ppoSignalColor: '#F06B72', ppoLineWidth: 2, ppoSignalLineWidth: 1, ppoHistUpColor: '#26A69A', ppoHistDownColor: '#EF5350', ppoLevels: '0' },
  },
  {
    id: 'pvo',
    name: 'Percentage Volume Oscillator (PVO)',
    shortName: 'PVO',
    category: 'pane',
    description: 'Osilator volume berbasis persentase selisih EMA volume cepat dan lambat, lengkap dengan garis sinyal dan histogram.',
    allowMultiple: false,
    defaultParams: { pvoFast: 12, pvoSlow: 26, pvoSignal: 9, pvoColor: '#5B9BD5', pvoSignalColor: '#F06B72', pvoLineWidth: 2, pvoSignalLineWidth: 1, pvoHistUpColor: '#26A69A', pvoHistDownColor: '#EF5350', pvoLevels: '0' },
  },
  {
    id: 'force_index',
    name: 'Elder Force Index (EFI)',
    shortName: 'ELDER FORCE',
    category: 'pane',
    description: 'EMA dari perubahan harga penutupan dikalikan volume; menunjukkan tekanan beli/jual dengan zero-line.',
    allowMultiple: false,
    defaultParams: { fiPeriod: 13, fiColor: '#F3C969', fiLineWidth: 2, fiLevels: '0' },
  },
  {
    id: 'elder_ray',
    name: 'Elder Ray – Bull & Bear Power',
    shortName: 'ELDER RAY',
    category: 'pane',
    description: 'Bull Power = High − EMA dan Bear Power = Low − EMA; membaca tekanan buyer/seller relatif terhadap trend EMA.',
    allowMultiple: false,
    defaultParams: { erLength: 13, erBullColor: '#26A69A', erBearColor: '#EF5350', erBullLineWidth: 2, erBearLineWidth: 2, erLevels: '0' },
  },
  {
    id: 'rvi',
    name: 'Relative Vigor Index (RVI)',
    shortName: 'RVI',
    category: 'pane',
    description: 'Rasio rata-rata berbobot close-open terhadap high-low dengan signal line empat-bar; output dibatasi hanya saat denominator valid.',
    allowMultiple: false,
    defaultParams: { rviLength: 10, rviSignalLength: 4, rviColor: '#5B9BD5', rviSignalColor: '#F06B72', rviLineWidth: 2, rviSignalLineWidth: 1, rviLevels: '0' },
  },
  {
    id: 'bb_percent',
    name: 'Bollinger Band Position (%B)',
    shortName: 'BB %B',
    category: 'pane',
    description: 'Posisi harga relatif terhadap upper/lower Bollinger Band; 0 berarti lower band, 1 berarti upper band.',
    allowMultiple: false,
    defaultParams: { bbpLength: 20, bbpStdDev: 2, bbpColor: '#7CD7C4', bbpLineWidth: 2, bbpLevels: '0, 0.5, 1' },
  },
  {
    id: 'schaff_trend_cycle', name: 'Schaff Trend Cycle (STC)', shortName: 'STC', category: 'pane',
    description: 'MACD dinormalisasi melalui dua tahap stochastic dan smoothing EMA; oscillator 0–100 untuk siklus momentum.',
    allowMultiple: false,
    defaultParams: { stcFast: 23, stcSlow: 50, stcCycle: 10, stcSmooth: 3, stcColor: '#A78BFA', stcLineWidth: 2, stcLevels: '25, 75' },
  },
  {
    id: 'chaikin_oscillator', name: 'Chaikin Oscillator (CHO)', shortName: 'CHAIKIN', category: 'pane',
    description: 'Selisih EMA cepat dan lambat dari Accumulation/Distribution Line; mengukur perubahan momentum aliran volume.',
    allowMultiple: false,
    defaultParams: { chOscFast: 3, chOscSlow: 10, chOscColor: '#5B9BD5', chOscLineWidth: 2, chOscLevels: '0' },
  },
  {
    id: 'ease_of_movement', name: 'Ease of Movement (EOM)', shortName: 'EOM', category: 'pane',
    description: 'Midpoint movement dikalikan rentang harga dan diskalakan volume; SMA menghaluskan kemudahan pergerakan harga per volume.',
    allowMultiple: false,
    defaultParams: { eomLength: 14, eomVolumeScale: 100000000, eomColor: '#F3C969', eomLineWidth: 2, eomLevels: '0' },
  },
  {
    id: 'price_volume_trend', name: 'Price Volume Trend (PVT)', shortName: 'PVT', category: 'pane',
    description: 'Kumulatif volume dikali persentase perubahan harga, dengan signal EMA untuk mengamati konfirmasi volume pada tren.',
    allowMultiple: false,
    defaultParams: { pvtSignalLength: 21, pvtColor: '#26A69A', pvtSignalColor: '#F06B72', pvtLineWidth: 2, pvtSignalLineWidth: 1, pvtLevels: '0' },
  },
  {
    id: 'horizontal_lines',
    name: 'Manual Horizontal Price Levels',
    shortName: 'H-LEVELS',
    category: 'overlay',
    description:
      'Garis horizontal manual pada pane harga: tambah, ubah, dan hapus level angka bebas, lalu atur ketebalan serta warna garisnya. Cocok untuk support/resistance psikologis, area entry, take profit, dan stop loss.',
    allowMultiple: true,
    defaultParams: {
      hlLevels: '',
      hlLineWidth: 2,
      hlColor: '#38BDF8',
    },
  },
];

function normalizeSource(raw: unknown): PriceSource {
  switch (raw) {
    case 'open':
    case 'high':
    case 'low':
    case 'hl2':
    case 'hlc3':
    case 'ohlc4':
    case 'hlcc4':
      return raw;
    default:
      return 'close';
  }
}

function extractSourceValue(c: Candle, source: PriceSource): number {
  switch (source) {
    case 'open':
      return c.open;
    case 'high':
      return c.high;
    case 'low':
      return c.low;
    case 'hl2':
      return (c.high + c.low) / 2;
    case 'hlc3':
      return (c.high + c.low + c.close) / 3;
    case 'ohlc4':
      return (c.open + c.high + c.low + c.close) / 4;
    case 'hlcc4':
      return (c.high + c.low + c.close + c.close) / 4;
    default:
      return c.close;
  }
}

function computeSMA(values: number[], length: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (length <= 0 || n < length) return out;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += values[i];
    if (i >= length) sum -= values[i - length];
    if (i >= length - 1) {
      out[i] = sum / length;
    }
  }
  return out;
}

function computePopulationStdev(
  values: number[],
  sma: (number | null)[],
  length: number
): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (length <= 0 || n < length) return out;
  for (let i = length - 1; i < n; i++) {
    const mean = sma[i];
    if (mean === null || !Number.isFinite(mean)) continue;
    let sumSq = 0;
    for (let j = i - length + 1; j <= i; j++) {
      const diff = values[j] - mean;
      sumSq += diff * diff;
    }
    out[i] = Math.sqrt(sumSq / length);
  }
  return out;
}

function computeRMA(values: number[], length: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (length <= 0 || n < length) return out;
  let sum = 0;
  for (let i = 0; i < length; i++) {
    sum += values[i];
  }
  let rma = sum / length;
  out[length - 1] = rma;
  for (let i = length; i < n; i++) {
    rma = (rma * (length - 1) + values[i]) / length;
    out[i] = rma;
  }
  return out;
}

function computeEMA(values: number[], length: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (length <= 0 || n < length) return out;
  if (length === 1) {
    for (let i = 0; i < n; i++) out[i] = values[i];
    return out;
  }
  let sum = 0;
  for (let i = 0; i < length; i++) {
    sum += values[i];
  }
  let ema = sum / length;
  out[length - 1] = ema;
  const k = 2 / (length + 1);
  for (let i = length; i < n; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function computeLWMA(values: number[], length: number): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (length <= 0 || n < length) return out;
  const weightDen = (length * (length + 1)) / 2;
  for (let i = length - 1; i < n; i++) {
    let weightedSum = 0;
    for (let j = 0; j < length; j++) {
      weightedSum += values[i - length + 1 + j] * (j + 1);
    }
    out[i] = weightedSum / weightDen;
  }
  return out;
}

function computeNullableMA(
  values: (number | null)[],
  length: number,
  method: StochasticMaMethod
): (number | null)[] {
  const n = values.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (length <= 0 || n === 0) return out;

  const firstValidIdx = values.findIndex((v) => v !== null && Number.isFinite(v));
  if (firstValidIdx === -1) return out;

  const dense: number[] = [];
  for (let i = firstValidIdx; i < n; i++) {
    const v = values[i];
    if (v === null || !Number.isFinite(v)) {
      dense.push(dense.length > 0 ? dense[dense.length - 1] : 0);
    } else {
      dense.push(v);
    }
  }

  let computed: (number | null)[];
  switch (method) {
    case 'ema':
      computed = computeEMA(dense, length);
      break;
    case 'smma':
      computed = computeRMA(dense, length);
      break;
    case 'lwma':
      computed = computeLWMA(dense, length);
      break;
    default:
      computed = computeSMA(dense, length);
      break;
  }

  for (let j = 0; j < computed.length; j++) {
    out[firstValidIdx + j] = computed[j];
  }
  return out;
}

export function parseStochLevels(raw: unknown): number[] {
  if (typeof raw !== 'string') return [20, 80, 50];
  const trimmed = raw.trim();
  if (!trimmed) return [];
  const nums: number[] = [];
  const seen = new Set<number>();
  for (const part of trimmed.split(',')) {
    const t = part.trim();
    if (!t) continue;
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0 || n > 100) continue;
    const rounded = Number(n.toFixed(2));
    if (!seen.has(rounded)) {
      seen.add(rounded);
      nums.push(rounded);
    }
    if (nums.length >= 10) break;
  }
  return nums;
}

export function candlesToDualOhlc(candles: readonly Candle[]): OHLC[] {
  return candles.map((c) => ({
    time: Number(c.time),
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
  }));
}

export function paramsToDualSettings(
  params: Record<string, number | boolean | string> = {},
  minTick = 1e-8
): DualSettings {
  const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, Math.round(num)));
  };
  const clampFloat = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, num));
  };
  const safeMinTick = Number.isFinite(minTick) && minTick > 0 ? Math.min(minTick, 1e-8) : 1e-8;

  const fullColors = getFullLayerColors({
    bullStrong: typeof params.sqzABullStrongColor === 'string' ? params.sqzABullStrongColor : undefined,
    bullWeak: typeof params.sqzABullWeakColor === 'string' ? params.sqzABullWeakColor : undefined,
    bearStrong: typeof params.sqzABearStrongColor === 'string' ? params.sqzABearStrongColor : undefined,
    bearRecovery: typeof params.sqzABearRecoveryColor === 'string' ? params.sqzABearRecoveryColor : undefined,
    neutral: typeof params.sqzANeutralColor === 'string' ? params.sqzANeutralColor : undefined,
    squeezeOn: typeof params.sqzASqueezeOnColor === 'string' ? params.sqzASqueezeOnColor : undefined,
    squeezeOff: typeof params.sqzASqueezeOffColor === 'string' ? params.sqzASqueezeOffColor : undefined,
    squeezeNeutral: typeof params.sqzASqueezeNeutralColor === 'string' ? params.sqzASqueezeNeutralColor : undefined,
    step: typeof params.sqzAStepColor === 'string' ? params.sqzAStepColor : undefined,
    ma: typeof params.sqzAMaColor === 'string' ? params.sqzAMaColor : undefined,
    zigZag: typeof params.sqzAZigZagColor === 'string' ? params.sqzAZigZagColor : undefined,
    swingHigh: typeof params.sqzASwingHighColor === 'string' ? params.sqzASwingHighColor : undefined,
    swingLow: typeof params.sqzASwingLowColor === 'string' ? params.sqzASwingLowColor : undefined,
  });

  return {
    full: {
      enabled: Boolean(params.sqzAEnabled ?? DEFAULT_DUAL_SETTINGS.full.enabled),
      calculation: {
        length: clampInt(params.sqzALength, 20, 2, 350),
        bbMultiplier: clampFloat(params.sqzABbMult, 2.0, 0.1, 20),
        kcMultiplier: clampFloat(params.sqzAKcMult, 1.5, 0.1, 20),
        maLength: clampInt(params.sqzAMaLength, 9, 1, 350),
        stepAtrFactor: clampFloat(params.sqzAStepAtrFactor, 0.05, 0.001, 5),
        minTick: safeMinTick,
      },
      colors: fullColors,
      showMomentumCandles: Boolean(params.sqzAShowMomentumCandles ?? true),
      candleWickFactor: clampFloat(params.sqzACandleWickFactor, 0.22, 0, 1),
      minimumWickFactor: clampFloat(params.sqzAMinimumWickFactor, 0.08, 0, 0.5),
      candleBodyTransparency: clampInt(params.sqzACandleBodyTransparency, 12, 0, 85),
      candleWickTransparency: clampInt(params.sqzACandleWickTransparency, 0, 0, 85),
      candleBorderTransparency: clampInt(params.sqzACandleBorderTransparency, 0, 0, 85),
      showStepLine: Boolean(params.sqzAShowStepLine ?? true),
      showMA: Boolean(params.sqzAShowMA ?? true),
      showSqueezeDots: Boolean(params.sqzAShowSqueezeDots ?? true),
      showZigZag: Boolean(params.sqzAShowZigZag ?? true),
      showMarketStructure: Boolean(params.sqzAShowMarketStructure ?? true),
    },
    // TRM Array adalah indikator independen (trm_array) dengan mapper
    // setelannya sendiri — tidak lagi digabung ke mapper TRM Candles.
    background: undefined,
  };
}

/** Setelan lengkap indikator independen TRM Array (kalkulasi + visual + palet). */
export type TrmArraySettings = BackgroundLayerSettings & {
  calculation: { length: number; bbMultiplier: number; kcMultiplier: number; minTick: number };
};

export function paramsToTrmArraySettings(
  params: Record<string, number | boolean | string> = {},
  minTick = 1e-8
): TrmArraySettings {
  const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, Math.round(num)));
  };
  const clampFloat = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, num));
  };
  const safeMinTick = Number.isFinite(minTick) && minTick > 0 ? Math.min(minTick, 1e-8) : 1e-8;
  const fallback = DEFAULT_DUAL_SETTINGS.background!;

  const colors = getBackgroundLayerColors({
    BULL_STRONG: typeof params.trmBullStrongColor === 'string' ? params.trmBullStrongColor : undefined,
    BULL_WEAK: typeof params.trmBullWeakColor === 'string' ? params.trmBullWeakColor : undefined,
    BEAR_STRONG: typeof params.trmBearStrongColor === 'string' ? params.trmBearStrongColor : undefined,
    BEAR_RECOVERY: typeof params.trmBearRecoveryColor === 'string' ? params.trmBearRecoveryColor : undefined,
    NEUTRAL: typeof params.trmNeutralColor === 'string' ? params.trmNeutralColor : undefined,
  });

  return {
    calculation: {
      length: clampInt(params.trmLength, 20, 2, 500),
      bbMultiplier: clampFloat(params.trmBbMult, 2.0, 0.1, 20),
      kcMultiplier: clampFloat(params.trmKcMult, 1.5, 0.1, 20),
      minTick: safeMinTick,
    },
    enabled: Boolean(params.trmEnabled ?? true),
    opacity: clampFloat(params.trmOpacity, fallback.opacity, 0, 1),
    heightAtr: clampFloat(params.trmHeightAtr, fallback.heightAtr, 0.05, 1.5),
    smoothing: clampInt(params.trmSmoothing, fallback.smoothing, 1, 20),
    sensitivity: clampFloat(params.trmSensitivity, fallback.sensitivity, 0.5, 12),
    minimumStrength: clampFloat(params.trmMinimumStrength, fallback.minimumStrength, 0, 0.75),
    showHighlights: Boolean(params.trmShowHighlights ?? true),
    highlightColor: typeof params.trmHighlightColor === 'string' ? params.trmHighlightColor : '#FFFFFF',
    highlightOpacity: clampFloat(params.trmHighlightOpacity, 0.72, 0, 1),
    showGlow: Boolean(params.trmShowGlow ?? true),
    colors,
  };
}

export function computeTrmArray(
  rawCandles: Candle[],
  params: Record<string, number | boolean | string> = {},
  minTick = 1e-8
): TrmArrayOutput {
  const cleanRes = sanitizeCandleSeries(rawCandles);
  const candles = cleanRes.ok ? cleanRes.value : [];
  const settings = paramsToTrmArraySettings(params, minTick);
  const colors = getBackgroundLayerColors(settings.colors);
  if (candles.length === 0 || !settings.enabled) {
    return { points: [], settings, colors, latest: null };
  }
  const ohlc = candlesToDualOhlc(candles);
  const corePoints = calculateTrmCorePoints(ohlc, settings.calculation);
  const points = composeTrmArrayPoints(ohlc, corePoints, settings);
  return {
    points,
    settings,
    colors,
    latest: points.length > 0 ? points[points.length - 1] : null,
  };
}

export function computeSqueezeMomentum(
  rawCandles: Candle[],
  params: Record<string, number | boolean | string> = {},
  minTick = 1e-8
): DualSqueezeOutput {
  const cleanRes = sanitizeCandleSeries(rawCandles);
  const candles = cleanRes.ok ? cleanRes.value : [];
  const settings = paramsToDualSettings(params, minTick);
  const fullColors = getFullLayerColors(settings.full.colors);
  const bgColors = getBackgroundLayerColors(settings.background?.colors);
  if (candles.length === 0) {
    return {
      points: [],
      settings,
      fullColors,
      bgColors,
      latest: null,
      structure: calculateSqueezeZigZagAndStructure([]),
    };
  }
  const ohlc = candlesToDualOhlc(candles);
  const points = calculateDualSqueezePanel(ohlc, settings);
  const fullPts = points.map((p) => p.full).filter((p): p is FullPoint => p !== null);
  const structure = settings.full.enabled
    ? calculateSqueezeZigZagAndStructure(fullPts)
    : calculateSqueezeZigZagAndStructure([]);
  return {
    points,
    settings,
    fullColors,
    bgColors,
    latest: points.length > 0 ? points[points.length - 1] : null,
    structure,
  };
}

export {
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
};

export function computeBb4Smma(
  rawCandles: Candle[],
  params: Record<string, number | boolean | string> = {},
  options?: { skipSanitize?: boolean }
): Bb4SmmaOutput {
  const boundedRawCandles = getIndicatorCalculationWindow(rawCandles);
  const candles = options?.skipSanitize
    ? boundedRawCandles
    : (() => {
        const cleanRes = sanitizeCandleSeries(boundedRawCandles);
        return cleanRes.ok ? cleanRes.value : [];
      })();
  const n = candles.length;
  const bbUpperSeries: LineValuePoint[] = [];
  const bbBasisSeries: LineValuePoint[] = [];
  const bbLowerSeries: LineValuePoint[] = [];
  const smma21Series: LineValuePoint[] = [];
  const smma50Series: LineValuePoint[] = [];
  const smma100Series: LineValuePoint[] = [];
  const smma200Series: LineValuePoint[] = [];
  if (n === 0) {
    return {
      bbUpperSeries,
      bbBasisSeries,
      bbLowerSeries,
      smma21Series,
      smma50Series,
      smma100Series,
      smma200Series,
    };
  }

  const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, Math.round(num)));
  };
  const clampFloat = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, num));
  };

  const bbSource = normalizeSource(params.bbSource);
  const bbLength = clampInt(params.bbLength, 20, 1, INDICATOR_HISTORY_LIMIT);
  const bbMult = clampFloat(params.bbMult, 2.0, 0.1, 20);

  const smmaSource = normalizeSource(params.smmaSource);
  const smma21Length = clampInt(params.smma21Length, 21, 1, INDICATOR_HISTORY_LIMIT);
  const smma50Length = clampInt(params.smma50Length, 50, 1, INDICATOR_HISTORY_LIMIT);
  const smma100Length = clampInt(params.smma100Length, 100, 1, INDICATOR_HISTORY_LIMIT);
  const smma200Length = clampInt(params.smma200Length, 200, 1, INDICATOR_HISTORY_LIMIT);

  const bbSrcArr = new Array<number>(n);
  const smmaSrcArr = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    const c = candles[i];
    bbSrcArr[i] = extractSourceValue(c, bbSource);
    smmaSrcArr[i] = extractSourceValue(c, smmaSource);
  }

  const bbBasisArr = computeSMA(bbSrcArr, bbLength);
  const bbStdevArr = computePopulationStdev(bbSrcArr, bbBasisArr, bbLength);

  const smma21Arr = computeRMA(smmaSrcArr, smma21Length);
  const smma50Arr = computeRMA(smmaSrcArr, smma50Length);
  const smma100Arr = computeRMA(smmaSrcArr, smma100Length);
  const smma200Arr = computeRMA(smmaSrcArr, smma200Length);

  for (let i = 0; i < n; i++) {
    const t = candles[i].time;
    const bbBasis = bbBasisArr[i];
    const bbStd = bbStdevArr[i];
    const bbDev = bbStd !== null ? bbMult * bbStd : null;
    const bbUpper = bbBasis !== null && bbDev !== null ? bbBasis + bbDev : null;
    const bbLower = bbBasis !== null && bbDev !== null ? bbBasis - bbDev : null;

    if (
      bbBasis !== null &&
      bbUpper !== null &&
      bbLower !== null &&
      Number.isFinite(bbBasis) &&
      Number.isFinite(bbUpper) &&
      Number.isFinite(bbLower)
    ) {
      bbUpperSeries.push({ time: t, value: bbUpper });
      bbBasisSeries.push({ time: t, value: bbBasis });
      bbLowerSeries.push({ time: t, value: bbLower });
    }

    const s21 = smma21Arr[i];
    const s50 = smma50Arr[i];
    const s100 = smma100Arr[i];
    const s200 = smma200Arr[i];

    if (s21 !== null && Number.isFinite(s21)) smma21Series.push({ time: t, value: s21 });
    if (s50 !== null && Number.isFinite(s50)) smma50Series.push({ time: t, value: s50 });
    if (s100 !== null && Number.isFinite(s100)) smma100Series.push({ time: t, value: s100 });
    if (s200 !== null && Number.isFinite(s200)) smma200Series.push({ time: t, value: s200 });
  }

  return {
    bbUpperSeries,
    bbBasisSeries,
    bbLowerSeries,
    smma21Series,
    smma50Series,
    smma100Series,
    smma200Series,
  };
}

export function computeStochastic(
  rawCandles: Candle[],
  params: Record<string, number | boolean | string> = {},
  options?: { skipSanitize?: boolean }
): StochasticOutput {
  const boundedRawCandles = getIndicatorCalculationWindow(rawCandles);
  const candles = options?.skipSanitize
    ? boundedRawCandles
    : (() => {
        const cleanRes = sanitizeCandleSeries(boundedRawCandles);
        return cleanRes.ok ? cleanRes.value : [];
      })();
  const n = candles.length;
  const levels = parseStochLevels(params.stochLevels ?? '20, 80, 50');
  if (n === 0) {
    return {
      kSeries: [],
      dSeries: [],
      levels,
      latest: null,
    };
  }

  const clampInt = (val: unknown, fallback: number, min: number, max: number) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    return Math.max(min, Math.min(max, Math.round(num)));
  };

  const kPeriod = clampInt(params.stochKPeriod, 35, 1, INDICATOR_HISTORY_LIMIT);
  const dPeriod = clampInt(params.stochDPeriod, 2, 1, INDICATOR_HISTORY_LIMIT);
  const slowing = clampInt(params.stochSlowing, 2, 1, INDICATOR_HISTORY_LIMIT);
  const priceField: StochasticPriceField =
    params.stochPriceField === 'close_close' ? 'close_close' : 'low_high';
  const maMethod: StochasticMaMethod =
    params.stochMaMethod === 'ema' ||
    params.stochMaMethod === 'smma' ||
    params.stochMaMethod === 'lwma'
      ? params.stochMaMethod
      : 'sma';

  const rawNum: (number | null)[] = new Array(n).fill(null);
  const rawDen: (number | null)[] = new Array(n).fill(null);

  for (let i = kPeriod - 1; i < n; i++) {
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - kPeriod + 1; j <= i; j++) {
      const c = candles[j];
      const hiVal = priceField === 'close_close' ? c.close : c.high;
      const loVal = priceField === 'close_close' ? c.close : c.low;
      if (hiVal > hh) hh = hiVal;
      if (loVal < ll) ll = loVal;
    }
    rawNum[i] = candles[i].close - ll;
    rawDen[i] = Math.max(0, hh - ll);
  }

  const maNum = computeNullableMA(rawNum, slowing, maMethod);
  const maDen = computeNullableMA(rawDen, slowing, maMethod);

  const kValues: (number | null)[] = new Array(n).fill(null);
  let lastK = 50;
  for (let i = 0; i < n; i++) {
    const numVal = maNum[i];
    const denVal = maDen[i];
    if (numVal === null || denVal === null || !Number.isFinite(numVal) || !Number.isFinite(denVal)) {
      continue;
    }
    let k: number;
    if (denVal <= 1e-12) {
      k = lastK;
    } else {
      k = Math.max(0, Math.min(100, (100 * numVal) / denVal));
    }
    lastK = k;
    kValues[i] = k;
  }

  const dValues = computeNullableMA(kValues, dPeriod, maMethod);

  const kSeries: LineValuePoint[] = [];
  const dSeries: LineValuePoint[] = [];
  let latestPoint: StochasticPoint | null = null;

  for (let i = 0; i < n; i++) {
    const t = candles[i].time;
    const kRaw = kValues[i];
    const dRaw = dValues[i];
    const k = kRaw !== null && Number.isFinite(kRaw) ? Math.max(0, Math.min(100, kRaw)) : null;
    const d = dRaw !== null && Number.isFinite(dRaw) ? Math.max(0, Math.min(100, dRaw)) : null;

    if (k !== null) {
      kSeries.push({ time: t, value: k });
    }
    if (d !== null) {
      dSeries.push({ time: t, value: d });
    }
    if (k !== null || d !== null) {
      latestPoint = { time: t, k, d };
    }
  }

  return {
    kSeries,
    dSeries,
    levels,
    latest: latestPoint,
  };
}

// Market structure is imported directly by its consumers to avoid a barrel cycle.

export { computeVwap, getVwapAnchorBucket } from './vwap';

export {
  QUANT_IDS,
  QUANT_OVERLAY_IDS,
  QUANT_PANE_IDS,
  QUANT_PANE_ORDER,
  computeQuantOverlayOutput,
  computeQuantPaneOutput,
  quantOverlayLineSpecs,
  quantPaneSeriesSpecs,
  type QuantOverlayOutput,
  type QuantPaneOutput,
  type QuantLineStyle,
  type QuantPaneSeriesSpec,
} from './quant';
