import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { INDICATOR_CATALOG } from '../indicators/calculations';
import { PanelLoadVeil, useEscapeToClose, usePanelBoot } from './PanelLoadVeil';
import type { IndicatorDefinition, IndicatorInstance } from '../indicators/types';
import type { UnifiedNativeIndicatorInfo } from './VelaChartPanel';
import {
  validateAddIndicatorAction,
  validateIndicatorParamPatch,
  validateSearchQuery,
} from '../validation/index';
import { INDICATOR_ALLOWED_KEYS, INDICATOR_PARAM_SPECS } from '../validation/indicatorValidation';
import { QUANT_IDS } from '../indicators/quant';
import {
  QUANT_PARAM_LABELS,
  QUANT_SUMMARIES,
  quantEnumLabels,
  quantParamGroup,
  quantParamLabel,
} from '../indicators/quantMeta';

interface IndicatorLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeIndicators: IndicatorInstance[];
  onAddIndicator: (def: IndicatorDefinition) => void;
  onRemoveIndicator: (instanceId: string) => void;
  onToggleVisibility: (instanceId: string) => void;
  onUpdateParams: (
    instanceId: string,
    paramPatch: Record<string, number | boolean | string>
  ) => void;
  onFlushSave?: () => void;
  initialEditId?: string | null;
  nativeIndicators?: UnifiedNativeIndicatorInfo[];
  onAddNativeIndicator?: (type: string) => void;
  onRemove¶»§q«^