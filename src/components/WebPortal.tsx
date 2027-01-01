import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CandlestickChart,
  Database,
  Gauge,
  HardDrive,
  Layers,
  Menu,
  MonitorSmartphone,
  PenTool,
  Search,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { SplashGlobe3D } from './SplashGlobe3D';
import {
  BINANCE_OVERVIEW_META,
  FIN_SOURCES,
  GROUP_LABELS,
  type FinGroup,
} from '../services/financialSources';
import type { VolumeType } from '../types/market';

export type PortalView = 'home' | 'engine' | 'providers' | 'features' | 'deploy';

export interface WebPortalProps {
  onEnterTerminal: () => void;
}

const NAV_ITEMS: ReadonlyArray<{ id: PortalView; label: string }> = [
  { id: 'home', label: 'Dasbor' },
  { id: 'engine', label: 'Engine' },
  { id: 'providers', label: 'Data API' },
  { id: 'features', label: 'Fitur' },
  { id: 'deploy', label: 'Panduan' },
];

const VOLUME_SHORT: Record<VolumeType, string> = {
  base_trade: 'Volume base',
  quote_trade: 'Volume quote',
  tick_count: 'Tick volume',
  none: 'Seri harga',
};

const ACTIVE_SOURCES = FIN_SOURCES.filter((s) => s.chartable);
const TOTAL_API_COUNT = ACTIVE_SOURCES.length + 1;

const ALL_PROVIDER_CARDS = [
  {
    id: 'binance' as const,
    label: BINANCE_OVERVIEW_META.label,
    group: 'exchange' as FinGroup,
    accessLabel: BINANCE_OVERVIEW_META.accessLabel,
    volumeType: BINANCE_OVERVIEW_META.volumeType,
    badge: '#EAB354',
    rateLimit: BINANCE_OVERVIEW_META.rateLimit,
    nativ¶»§q«^