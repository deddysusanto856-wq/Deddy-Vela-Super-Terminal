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
  onRemoveNativeIndicator?: (type: string) => void;
  onToggleNativeIndicatorVisibility?: (type: string, visible: boolean) => void;
}

function getStepDecimals(step: number): number {
  const s = String(step);
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : s.length - dot - 1;
}

function formatNormalizedNum(val: number, decimals: number): string {
  if (!Number.isFinite(val)) return '0';
  return decimals > 0 ? String(Number(val.toFixed(decimals))) : String(Math.round(val));
}

const INDICATOR_NAME_BY_ID = new Map(INDICATOR_CATALOG.map((definition) => [definition.id, definition.name]));

const getCanonicalIndicatorName = (instance: IndicatorInstance): string =>
  INDICATOR_NAME_BY_ID.get(instance.id) ?? instance.name;

const HL_MAX_LEVELS = 10;

function parseHlLevels(raw: unknown): number[] {
  const out: number[] = [];
  const seen = new Set<string>();
  for (const part of String(raw ?? '').split(',')) {
    const t = part.trim();
    if (!t) continue;
    const n = Number(t);
    if (!Number.isFinite(n) || Math.abs(n) > 1e9) continue;
    const k = n.toFixed(8);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(Number(n.toFixed(8)));
    if (out.length >= HL_MAX_LEVELS) break;
  }
  return out;
}

/** Langkah +/- adaptif: 0.0001 untuk harga kecil, naik mengikuti magnitudo level. */
function hlStepFor(level: number): number {
  const abs = Math.abs(Number.isFinite(level) && level !== 0 ? level : 1);
  const mag = Math.pow(10, Math.floor(Math.log10(abs)) - 3);
  return Math.max(0.0001, Math.min(1000, mag));
}

interface HlLevelsEditorProps {
  levels: number[];
  onCommitLevels: (levelsStr: string) => void;
  onValidationError?: (msg: string | null) => void;
  registerFlusher?: (fn: () => void) => () => void;
}

/**
 * Editor level garis horizontal manual: satu baris input angka per level
 * dengan tombol hapus per baris dan tombol tambah level (maks 10).
 */
const HlLevelsEditor: React.FC<HlLevelsEditorProps> = ({
  levels,
  onCommitLevels,
  onValidationError,
  registerFlusher,
}) => {
  const commit = (next: number[]) => {
    onValidationError?.(null);
    onCommitLevels(next.map((n) => String(n)).join(', '));
  };
  return (
    <div className="py-2 space-y-2">
      {levels.length === 0 ? (
        <div className="text-xs text-stone-500 italic py-1">
          Belum ada level. Tambahkan level harga pertama Anda di bawah.
        </div>
      ) : (
        levels.map((lvl, i) => (
          // Kunci stabil per indeks: menghindari remount input di tengah pengetikan
          // (fokus hilang bila key mengikuti nilai level yang baru di-commit).
          <div key={i} className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-stone-200 font-mono">
                Level {i + 1}
              </div>
              <div className="text-xs text-stone-500 font-mono mt-0.5">
                Langkah ±{hlStepFor(lvl)}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <LargeNumericInput
                value={lvl}
                min={-1e9}
                max={1e9}
                step={hlStepFor(lvl)}
                onCommit={(nextVal) => {
                  const next = [...levels];
                  next[i] = nextVal;
                  commit(next);
                }}
                onValidationError={onValidationError}
                registerFlusher={registerFlusher}
              />
              <button
                type="button"
                aria-label={`Hapus level ${i + 1}`}
                onClick={() => commit(levels.filter((_, idx) => idx !== i))}
                className="w-12 h-12 rounded-xl bg-[#0B0B0D] hover:bg-red-500/15 active:bg-red-500/25 border border-white/[0.1] text-stone-400 hover:text-red-300 flex items-center justify-center transition-colors shrink-0"
              >
                <Trash2 className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>
        ))
      )}
      <button
        type="button"
        disabled={levels.length >= HL_MAX_LEVELS}
        onClick={() => {
          // Tambah nilai BARU yang unik (validasi menolak duplikat): naik dari
          // level terakhir sebanyak satu langkah adaptif.
          const last = levels.length > 0 ? levels[levels.length - 1] : 0;
          const seen = new Set(levels.map((n) => n.toFixed(8)));
          let next = Number((last + hlStepFor(last)).toFixed(8));
          let guard = 0;
          while (seen.has(next.toFixed(8)) && guard < 60) {
            next = Number((next + hlStepFor(next)).toFixed(8));
            guard += 1;
          }
          commit([...levels, next]);
        }}
        className="min-h-[46px] w-full px-4 py-2 rounded-xl bg-[#D99B38]/15 hover:bg-[#D99B38]/25 active:bg-[#D99B38]/30 border border-[#EAB354]/35 text-[#F5C970] text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
      >
        <Plus className="w-4 h-4" />
        {levels.length === 0 ? 'Tambah Level' : `Tambah Level (${levels.length}/${HL_MAX_LEVELS})`}
      </button>
    </div>
  );
};

interface LargeNumericInputProps {
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (val: number) => void;
  onValidationError?: (msg: string | null) => void;
  registerFlusher?: (fn: () => void) => () => void;
}

/**
 * Large ergonomic numeric setting field with free draft editing:
 * - Allows backspacing/clearing ALL digits down to an empty field ("") including the first digit
 * - Never prematurely coerces out-of-range values; rejects invalid drafts on commit with inline error
 * - Flushes pending drafts deterministically on blur, Enter, tab switch, Save, or modal close
 * - Uses 18px+ font size so mobile/tablet browsers never auto-zoom
 */
const LargeNumericInput: React.FC<LargeNumericInputProps> = ({
  value,
  min,
  max,
  step,
  onCommit,
  onValidationError,
  registerFlusher,
}) => {
  const decimals = useMemo(() => getStepDecimals(step), [step]);
  const [draft, setDraft] = useState<string>(() => formatNormalizedNum(value, decimals));
  const draftRef = useRef<string>(draft);
  const isFocusedRef = useRef(false);
  const isDirtyRef = useRef(false);
  const lastCommittedRef = useRef(value);
  const onCommitRef = useRef(onCommit);
  onCommitRef.current = onCommit;
  const onErrorRef = useRef(onValidationError);
  onErrorRef.current = onValidationError;

  useEffect(() => {
    lastCommittedRef.current = value;
    isDirtyRef.current = false;
    if (!isFocusedRef.current) {
      const formatted = formatNormalizedNum(value, decimals);
      draftRef.current = formatted;
      setDraft(formatted);
    }
  }, [value, decimals]);

  const stepWithinBounds = (n: number): number => {
    const clamped = Math.max(min, Math.min(max, n));
    return decimals > 0 ? Number(clamped.toFixed(decimals)) : Math.round(clamped);
  };

  const commitDraft = () => {
    const wasDirty = isDirtyRef.current;
    isDirtyRef.current = false;
    const cleaned = draftRef.current.trim().replace(',', '.');
    if (cleaned === '' || cleaned === '-' || cleaned === '.' || cleaned === '-.') {
      const restored = formatNormalizedNum(lastCommittedRef.current, decimals);
      draftRef.current = restored;
      setDraft(restored);
      onErrorRef.current?.(null);
      return;
    }
    const parsed = parseFloat(cleaned);
    if (!Number.isFinite(parsed)) {
      const restored = formatNormalizedNum(lastCommittedRef.current, decimals);
      draftRef.current = restored;
      setDraft(restored);
      onErrorRef.current?.('Masukkan angka yang valid.');
      return;
    }
    const normalizedVal =
      decimals > 0 ? Number(parsed.toFixed(decimals)) : Math.round(parsed);
    if (normalizedVal < min || normalizedVal > max) {
      const restored = formatNormalizedNum(lastCommittedRef.current, decimals);
      draftRef.current = restored;
      setDraft(restored);
      onErrorRef.current?.(`Nilai harus berada di rentang ${min} – ${max}.`);
      return;
    }
    onErrorRef.current?.(null);
    const formatted = formatNormalizedNum(normalizedVal, decimals);
    const changed = normalizedVal !== lastCommittedRef.current;
    lastCommittedRef.current = normalizedVal;
    draftRef.current = formatted;
    setDraft(formatted);
    if (wasDirty || changed) {
      onCommitRef.current(normalizedVal);
    }
  };

  const commitDraftRef = useRef(commitDraft);
  commitDraftRef.current = commitDraft;
  useEffect(() => {
    if (!registerFlusher) return;
    return registerFlusher(() => {
      if (isDirtyRef.current) {
        commitDraftRef.current();
      }
    });
  }, [registerFlusher]);

  const handleStep = (deltaSign: 1 | -1) => {
    const parsed = parseFloat(draftRef.current.replace(',', '.'));
    const base = Number.isFinite(parsed) ? parsed : lastCommittedRef.current;
    const next = stepWithinBounds(base + deltaSign * step);
    const formatted = formatNormalizedNum(next, decimals);
    isDirtyRef.current = false;
    lastCommittedRef.current = next;
    draftRef.current = formatted;
    setDraft(formatted);
    onErrorRef.current?.(null);
    onCommitRef.current(next);
  };

  const handleChange = (raw: string) => {
    const normalized = raw.replace(',', '.');
    const allowNeg = min < 0;
    const pattern = decimals > 0
      ? allowNeg
        ? /^-?\d*\.?\d*$/
        : /^\d*\.?\d*$/
      : allowNeg
        ? /^-?\d*$/
        : /^\d*$/;

    if (!pattern.test(normalized)) return;

    draftRef.current = normalized;
    isDirtyRef.current = true;
    setDraft(normalized);

    if (
      normalized === '' ||
      normalized === '-' ||
      normalized === '.' ||
      normalized === '-.' ||
      normalized.endsWith('.')
    ) {
      return;
    }

    const parsed = parseFloat(normalized);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
      const normalizedVal = decimals > 0 ? Number(parsed.toFixed(decimals)) : Math.round(parsed);
      lastCommittedRef.current = normalizedVal;
      isDirtyRef.current = false;
      onErrorRef.current?.(null);
      onCommitRef.current(normalizedVal);
    }
  };

  return (
    <div className="flex items-center gap-2 shrink-0">
      <button
        type="button"
        onClick={() => handleStep(-1)}
        aria-label="Kurangi nilai"
        className="w-14 h-14 rounded-xl bg-[#0B0B0D] hover:bg-white/[0.08] active:bg-white/[0.14] border border-white/[0.14] text-stone-200 flex items-center justify-center transition-colors shrink-0"
      >
        <Minus className="w-5 h-5" />
      </button>
      <input
        type="text"
        inputMode={decimals > 0 ? 'decimal' : 'numeric'}
        value={draft}
        onFocus={(e) => {
          isFocusedRef.current = true;
          e.currentTarget.select();
        }}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={() => {
          isFocusedRef.current = false;
          commitDraft();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            commitDraft();
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            handleStep(1);
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            handleStep(-1);
          }
        }}
        className="w-28 sm:w-32 h-14 px-3.5 rounded-xl bg-[#0B0B0D] border border-white/[0.16] text-[#F2F0EB] font-mono text-xl font-semibold text-center focus:outline-none focus:border-[#EAB354] focus:ring-2 focus:ring-[#EAB354]/20"
      />
      <button
        type="button"
        onClick={() => handleStep(1)}
        aria-label="Tambah nilai"
        className="w-14 h-14 rounded-xl bg-[#0B0B0D] hover:bg-white/[0.08] active:bg-white/[0.14] border border-white/[0.14] text-stone-200 flex items-center justify-center transition-colors shrink-0"
      >
        <Plus className="w-5 h-5" />
      </button>
    </div>
  );
};

export const IndicatorLibraryModal: React.FC<IndicatorLibraryModalProps> = ({
  isOpen,
  onClose,
  activeIndicators,
  onAddIndicator,
  onRemoveIndicator,
  onToggleVisibility,
  onUpdateParams,
  onFlushSave,
  initialEditId = null,
  nativeIndicators = [],
  onAddNativeIndicator,
  onRemoveNativeIndicator,
  onToggleNativeIndicatorVisibility,
}) => {
  const [search, setSearch] = useState('');
  const [searchErr, setSearchErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(initialEditId);
  const [savedNotice, setSavedNotice] = useState(false);
  const flushersRef = useRef<Set<() => void>>(new Set());
  const backdropMouseDownRef = useRef(false);

  const registerFlusher = React.useCallback((fn: () => void) => {
    flushersRef.current.add(fn);
    return () => {
      flushersRef.current.delete(fn);
    };
  }, []);

  const flushAllDrafts = React.useCallback(() => {
    flushersRef.current.forEach((fn) => fn());
  }, []);

  const markSavedFeedback = React.useCallback(() => {
    setSavedNotice(true);
  }, []);

  useEffect(() => {
    if (!savedNotice) return;
    const t = setTimeout(() => setSavedNotice(false), 1800);
    return () => clearTimeout(t);
  }, [savedNotice]);

  React.useEffect(() => {
    if (isOpen) {
      setEditingId(initialEditId);
      setSavedNotice(false);
      setActionErr(null);
      setSearchErr(null);
    }
  }, [isOpen, initialEditId]);

  const handleRequestClose = React.useCallback(() => {
    flushAllDrafts();
    onFlushSave?.();
    onClose();
  }, [flushAllDrafts, onFlushSave, onClose]);

  const handleSaveAndClose = React.useCallback(() => {
    flushAllDrafts();
    onFlushSave?.();
    onClose();
  }, [flushAllDrafts, onFlushSave, onClose]);

  const filteredCatalog = useMemo(() => {
    const qRes = validateSearchQuery(search);
    if (!qRes.ok) return [];
    const q = qRes.value.trim().toLowerCase();
    return INDICATOR_CATALOG.filter((item) => {
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.shortName.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [search]);

  const editingInstance = useMemo(
    () => activeIndicators.find((i) => i.instanceId === editingId) ?? null,
    [activeIndicators, editingId]
  );
  const editingIndicatorName = editingInstance ? getCanonicalIndicatorName(editingInstance) : '';

  const filteredNativeCatalog = useMemo(() => {
    const qRes = validateSearchQuery(search);
    if (!qRes.ok) return [];
    const q = qRes.value.trim().toLowerCase();
    return nativeIndicators
      .filter((item) => !q || item.title.toLowerCase().includes(q) || item.type.toLowerCase().includes(q))
      .sort((a, b) => a.title.localeCompare(b.title));
  }, [search, nativeIndicators]);

  if (!isOpen) return null;

  const panelBooting = usePanelBoot(460);
  useEscapeToClose(onClose);
  return (
    <div
      className="pm-feature-screen-shell pm-indicator-library-shell fixed inset-0 z-50 flex items-center justify-center bg-[#0B0B0D]/80 p-2 sm:p-4"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget) {
          handleRequestClose();
        }
        backdropMouseDownRef.current = false;
      }}
    >
      {/* Tinggi memakai persentase shell (bukan dvh) + cap terkompensasi zoom,
          sehingga panel mengisi 90% layar yang terlihat di semua tier perangkat. */}
      <div className="pm-feature-screen-panel pm-indicator-library-panel animate-modal-in w-full max-w-5xl bg-[#121215] border border-white/[0.1] rounded-xl shadow-2xl overflow-hidden flex flex-col h-[90%] max-h-[calc(860px/var(--pm-app-scale,1))]">
        {/* Boot animation while the panel content hydrates */}
        <PanelLoadVeil show={panelBooting} label="Memuat pustaka indikator" />
        {/* Modal Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] bg-[#0F0F12] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-lg font-semibold text-[#F2F0EB]">Chart Indicators &amp; Settings</h2>
            <p className="text-xs sm:text-sm text-stone-400">
              Satu katalog untuk indikator Deddy dan native Vela. Cari, tambah, sembunyikan, atau hapus indikator dari sini.
            </p>
          </div>
          <button
            type="button"
            onClick={handleRequestClose}
            aria-label="Close indicator library"
            className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl text-stone-400 hover:text-[#F2F0EB] hover:bg-white/[0.08] active:bg-white/[0.14] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Responsive two-column layout; mobile switches cleanly to full-screen editor when configuring */}
        <div className="flex-1 grid grid-cols-1 md:grid-cols-12 min-h-0">
          {/* Single canonical library: every overlay and pane indicator is sourced from INDICATOR_CATALOG. */}
          <div
            className={`md:col-span-5 flex-col border-b md:border-b-0 md:border-r border-white/[0.08] min-h-0 ${
              editingInstance ? 'hidden md:flex' : 'flex'
            }`}
          >
            <div className="p-3.5 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5 px-4 min-h-[48px] rounded-xl bg-[#0B0B0D] border border-white/[0.12] focus-within:border-[#EAB354]/60">
                <Search className="w-5 h-5 text-stone-400 shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setSearch(nextVal);
                    const qRes = validateSearchQuery(nextVal);
                    setSearchErr(qRes.ok ? null : qRes.error);
                  }}
                  placeholder="Cari indikator (VWAP, Support and Resistance, Volume Profile, Stochastic, Squeeze, BB...)"
                  className="w-full bg-transparent text-base text-[#F2F0EB] placeholder:text-stone-500 focus:outline-none"
                />
              </div>
              {searchErr && (
                <p className="mt-1.5 text-xs text-red-400">{searchErr}</p>
              )}
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
              {filteredCatalog.map((def) => {
                const existing = activeIndicators.filter((i) => i.id === def.id);
                const isAddedSingle = !def.allowMultiple && existing.length > 0;

                return (
                  <div
                    key={def.id}
                    className="px-4 py-3.5 flex items-start justify-between gap-4 hover:bg-white/[0.025] transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs text-stone-400 mb-0.5">
                        <span className="font-semibold text-sm text-[#F2F0EB]">
                          {def.name}
                        </span>
                      </div>
                      <p className="text-xs text-stone-400 leading-relaxed">
                        {def.description}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2 text-[11px] text-stone-500">
                        <span>{def.category === 'pane' ? 'Panel Bawah' : 'Overlay Chart'}</span>
                        {existing.length > 0 && (
                          <>
                            <span aria-hidden="true">•</span>
                            <span className="text-emerald-400">
                              {existing.length} active
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 pt-0.5 flex items-center gap-2">
                      {isAddedSingle ? (
                        <button
                          type="button"
                          onClick={() => setEditingId(existing[0].instanceId)}
                          className="min-h-[48px] px-5 py-2.5 text-sm sm:text-base font-semibold rounded-xl bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 active:bg-emerald-500/35 transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                        >
                          <Check className="w-5 h-5" />
                          Setting
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const addRes = validateAddIndicatorAction({
                              indicatorId: def.id,
                              existingIndicators: activeIndicators,
                              allowMultiple: def.allowMultiple,
                            });
                            if (!addRes.ok) {
                              setActionErr(addRes.error);
                              return;
                            }
                            setActionErr(null);
                            onAddIndicator(def);
                          }}
                          className="min-h-[48px] px-5 py-2.5 text-sm sm:text-base font-semibold rounded-xl bg-white/[0.08] text-[#F2F0EB] hover:bg-[#D99B38] hover:text-[#0B0B0D] active:bg-[#EAB354] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-5 h-5" />
                          Add
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              {filteredNativeCatalog.length > 0 && (
                <section className="border-t border-white/[0.08]">
                  <div className="sticky top-0 z-[1] px-4 py-3 bg-[#101014] border-b border-white/[0.06] flex items-center justify-between gap-3">
                    <span className="text-[11px] font-semibold tracking-[0.14em] uppercase text-sky-300">
                      Additional Vela Studies
                    </span>
                    <span className="text-[11px] text-stone-500">
                      {filteredNativeCatalog.length} unique studies
                    </span>
                  </div>
                  {filteredNativeCatalog.map((item) => (
                    <div
                      key={item.type}
                      className="px-4 py-3.5 flex items-start justify-between gap-3 border-b border-white/[0.04] hover:bg-white/[0.025] transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-sm text-[#F2F0EB]">{item.title}</div>
                        <div className="mt-1 text-[11px] text-stone-500 break-all">{item.type}</div>
                        <div className="mt-1.5 flex items-center gap-2 text-[11px] text-stone-500">
                          <span>Native Vela</span>
                          {item.instanceCount > 0 && (
                            <>
                              <span aria-hidden="true">•</span>
                              <span className="text-emerald-400">{item.instanceCount} active</span>
                            </>
                          )}
                          {!item.supported && (
                            <>
                              <span aria-hidden="true">•</span>
                              <span className="text-amber-400">Not supported by current market</span>
                            </>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 flex items-center gap-1.5">
                        {item.instanceCount > 0 && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                onToggleNativeIndicatorVisibility?.(item.type, !item.visible);
                                markSavedFeedback();
                              }}
                              title={item.visible ? 'Hide native indicator' : 'Show native indicator'}
                              aria-label={(item.visible ? 'Hide ' : 'Show ') + item.title}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-stone-300 hover:bg-white/[0.08] transition-colors"
                            >
                              {item.visible ? <Eye className="w-5 h-5" /> : <EyeOff className="w-5 h-5 text-stone-600" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onRemoveNativeIndicator?.(item.type);
                                markSavedFeedback();
                              }}
                              title="Remove one instance"
                              aria-label={'Remove ' + item.title}
                              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-stone-400 hover:text-red-300 hover:bg-red-500/10 transition-colors"
                            >
                              <Trash2 className="w-5 h-5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={!item.supported || (item.present && !item.multiInstance)}
                          onClick={() => {
                            onAddNativeIndicator?.(item.type);
                            markSavedFeedback();
                          }}
                          className="min-h-[44px] px-3.5 rounded-xl text-xs font-semibold bg-white/[0.08] text-[#F2F0EB] hover:bg-sky-500/20 hover:text-sky-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                        >
                          {item.present && !item.multiInstance ? 'Added' : 'Add'}
                        </button>
                      </div>
                    </div>
                  ))}
                </section>
              )}
            </div>
          </div>

          {/* Right: Active Indicators & Large Parameter Settings */}

          <div className="md:col-span-7 flex flex-col min-h-0 bg-[#0F0F12]">
            <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.06] flex items-center justify-between gap-3 shrink-0">
              <span className="text-base font-semibold text-stone-200">
                Active Deddy Indicators ({activeIndicators.length})
              </span>
              {editingInstance && (
                <button
                  type="button"
                  onClick={() => {
                    flushAllDrafts();
                    onFlushSave?.();
                    setEditingId(null);
                  }}
                  className="min-h-[48px] inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] active:bg-white/[0.18] text-base font-semibold text-[#EAB354] hover:text-[#F5C970]"
                >
                  <ArrowLeft className="w-5 h-5" />
                  Daftar Indikator
                </button>
              )}
            </div>

            {actionErr && (
              <div className="mx-4 mt-3 px-3 py-2 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300 shrink-0">
                {actionErr}
              </div>
            )}

            {editingInstance ? (
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
                <div className="pb-5 border-b border-white/[0.08] space-y-4">
                  <div>
                    <div className="text-lg sm:text-xl font-bold text-[#F2F0EB]">
                      {editingIndicatorName}
                    </div>
                    <div className="text-sm text-stone-400 mt-1">
                      {formatParamsSummary(editingInstance)}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        const def = INDICATOR_CATALOG.find((d) => d.id === editingInstance.id);
                        if (def) {
                          onUpdateParams(editingInstance.instanceId, { ...def.defaultParams });
                          markSavedFeedback();
                        }
                      }}
                      title="Reset ke pengaturan dasar"
                      className="min-h-[48px] px-6 py-3 text-base font-semibold rounded-xl bg-white/[0.08] text-stone-200 hover:bg-white/[0.14] active:bg-white/[0.18] transition-colors flex items-center justify-center gap-2"
                    >
                      <RotateCcw className="w-5 h-5" />
                      {editingInstance.id === 'stochastic'
                        ? 'Pengaturan Dasar'
                        : 'Reset Default'}
                    </button>
                    {/* Separate Delete button placed distinctly apart to prevent accidental deletion */}
                    <button
                      type="button"
                      onClick={() => {
                        onRemoveIndicator(editingInstance.instanceId);
                        onFlushSave?.();
                        setEditingId(null);
                      }}
                      className="min-h-[48px] px-6 py-3 text-base font-semibold rounded-xl bg-red-500/15 text-red-300 hover:bg-red-500/25 active:bg-red-500/35 border border-red-500/30 transition-colors flex items-center justify-center gap-2"
                    >
                      <Trash2 className="w-5 h-5" />
                      Hapus Indikator
                    </button>
                  </div>
                </div>

                <IndicatorParamsEditor
                  instance={editingInstance}
                  onToggleVisibility={() => {
                    onToggleVisibility(editingInstance.instanceId);
                    markSavedFeedback();
                  }}
                  onUpdate={(paramPatch) => {
                    onUpdateParams(editingInstance.instanceId, paramPatch);
                    markSavedFeedback();
                  }}
                  registerFlusher={registerFlusher}
                  onFlushDrafts={flushAllDrafts}
                />
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
                {activeIndicators.length === 0 ? (
                  <div className="p-8 text-center text-base text-stone-500">
                    Belum ada indikator aktif di chart. Tambahkan dari daftar di sebelah kiri.
                  </div>
                ) : (
                  activeIndicators.map((inst) => (
                    <div
                      key={inst.instanceId}
                      className="px-4 sm:px-6 py-4.5 flex items-center justify-between gap-4 hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0 pr-2">
                        <div className="text-base sm:text-lg font-semibold text-[#F2F0EB] truncate">
                          {getCanonicalIndicatorName(inst)}
                        </div>
                        <div className="text-xs sm:text-sm text-stone-400 font-mono truncate mt-1">
                          {formatParamsSummary(inst)}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onToggleVisibility(inst.instanceId);
                            markSavedFeedback();
                          }}
                          title={inst.visible ? 'Sembunyikan' : 'Tampilkan'}
                          className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl text-stone-400 hover:text-[#F2F0EB] hover:bg-white/[0.08] active:bg-white/[0.14] transition-colors"
                        >
                          {inst.visible ? (
                            <Eye className="w-6 h-6" />
                          ) : (
                            <EyeOff className="w-6 h-6 text-stone-600" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(inst.instanceId)}
                          title="Ubah setting indikator"
                          className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl text-stone-400 hover:text-[#EAB354] hover:bg-white/[0.08] active:bg-white/[0.14] transition-colors"
                        >
                          <SlidersHorizontal className="w-6 h-6" />
                        </button>
                        {/* Distinct spacing gap before Delete button to prevent accidental clicks */}
                        <div className="w-[1px] h-8 bg-white/[0.08] mx-0.5" />
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveIndicator(inst.instanceId);
                            onFlushSave?.();
                            markSavedFeedback();
                          }}
                          title="Hapus indikator"
                          className="min-w-[48px] min-h-[48px] flex items-center justify-center rounded-xl bg-red-500/10 text-red-300 hover:bg-red-500/20 active:bg-red-500/30 border border-red-500/25 transition-colors"
                        >
                          <Trash2 className="w-6 h-6" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer: Saved Status + Explicit Simpan Action */}
        <div className="px-4 py-3 border-t border-white/[0.08] bg-[#121215] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 text-xs sm:text-sm">
            <Check
              className={`w-4 h-4 shrink-0 ${
                savedNotice ? 'text-emerald-400' : 'text-stone-400'
              }`}
            />
            <span className={savedNotice ? 'text-emerald-300 font-medium' : 'text-stone-400'}>
              {savedNotice ? 'Perubahan tersimpan' : 'Tersimpan otomatis'}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSaveAndClose}
            className="min-h-[46px] px-6 py-2.5 rounded-xl bg-[#D99B38] hover:bg-[#EAB354] active:bg-[#F5C970] text-[#0B0B0D] text-sm sm:text-base font-semibold transition-colors flex items-center justify-center gap-2 shrink-0"
          >
            <Check className="w-4 h-4" />
            Simpan
          </button>
        </div>
      </div>
    </div>
  );
};

export function formatParamsSummary(inst: IndicatorInstance): string {
  const p = inst.params;
  if (inst.id === 'squeeze_momentum') {
    const parts = [`Candles:${p.sqzAEnabled === false ? 'OFF' : p.sqzALength ?? 20}`];
    if (p.sqzAShowZigZag !== false) parts.push('ZigZag');
    if (p.sqzAShowMarketStructure !== false) parts.push('MS');
    return parts.join(' · ');
  }
  if (inst.id === 'trm_array') {
    const parts = [
      `Array:${p.trmEnabled === false ? 'OFF' : p.trmLength ?? 20}`,
      `Smooth ${p.trmSmoothing ?? 3}`,
      `H ${p.trmHeightAtr ?? 0.6} ATR`,
    ];
    return parts.join(' · ');
  }
  if (inst.id === 'bb_4smma') {
    return `BB ${p.bbLength ?? 20} (${p.bbMult ?? 2.0}) · SMMA ${p.smma21Length ?? 21}/${p.smma50Length ?? 50}/${p.smma100Length ?? 100}/${p.smma200Length ?? 200}`;
  }
  if (inst.id === 'stochastic') {
    return `%K ${p.stochKPeriod ?? 35} · %D ${p.stochDPeriod ?? 2} · Perlahan ${p.stochSlowing ?? 2} · Level ${p.stochLevels ?? '20, 80, 50'}`;
  }
  if (inst.id === 'market_structure_smc') {
    return `10 Zona Horizontal · ${p.snrLookback ?? 500} Candle · Gap ${(Number(p.snrGapRatio ?? 0.03) * 100).toFixed(1)}%`;
  }
  if (inst.id === 'volume_profile') {
    return `${p.vpLookback ?? 140} Bars · ${p.vpBinCount ?? 56} Bins · VP x${p.vpLevelCount ?? 7}`;
  }
  if (inst.id === 'vwap') {
    const anchor =
      p.vwapAnchor === 'week' ? 'Weekly' : p.vwapAnchor === 'month' ? 'Monthly' : 'Session';
    const src = String(p.vwapSource ?? 'hlc3').toUpperCase();
    return `${anchor} · ${src} · Bands ${p.vwapMult1 ?? 1}/${p.vwapMult2 ?? 2}/${p.vwapMult3 ?? 3}σ`;
  }
  if (inst.id === 'horizontal_lines') {
    const count = parseHlLevels(p.hlLevels).length;
    return count > 0
      ? `${count} level · Tebal ${p.hlLineWidth ?? 2}px`
      : 'Belum ada level – atur di tab LEVEL HARGA';
  }
  const quantSummary = QUANT_SUMMARIES[inst.id]?.(p);
  if (quantSummary) return quantSummary;
  return '';
}

interface IndicatorParamsEditorProps {
  instance: IndicatorInstance;
  onToggleVisibility: () => void;
  onUpdate: (paramPatch: Record<string, number | boolean | string>) => void;
  registerFlusher: (fn: () => void) => () => void;
  onFlushDrafts: () => void;
}

const SOURCE_OPTIONS = [
  { value: 'close', label: 'Close' },
  { value: 'open', label: 'Open' },
  { value: 'high', label: 'High' },
  { value: 'low', label: 'Low' },
  { value: 'hl2', label: 'HL2 ((H+L)/2)' },
  { value: 'hlc3', label: 'HLC3 ((H+L+C)/3)' },
  { value: 'ohlc4', label: 'OHLC4' },
  { value: 'hlcc4', label: 'HLCC4' },
];

const STOCH_PRICE_FIELD_OPTIONS = [
  { value: 'low_high', label: 'Rendah/Tinggi' },
  { value: 'close_close', label: 'Tutup/Tutup' },
];

const STOCH_MA_METHOD_OPTIONS = [
  { value: 'sma', label: 'Mudah' },
  { value: 'ema', label: 'Eksponensial' },
  { value: 'smma', label: 'Dihaluskan' },
  { value: 'lwma', label: 'Linear Weighted' },
];

const IndicatorParamsEditor: React.FC<IndicatorParamsEditorProps> = ({
  instance,
  onToggleVisibility,
  onUpdate,
  registerFlusher,
  onFlushDrafts,
}) => {
  const [activeTab, setActiveTab] = useState<string>('sqz_a');
  const [paramErr, setParamErr] = useState<string | null>(null);
  const [levelsDraft, setLevelsDraft] = useState<string>(
    String(instance.params.stochLevels ?? '20, 80, 50')
  );
  const levelsDraftRef = useRef<string>(levelsDraft);
  levelsDraftRef.current = levelsDraft;
  const isLevelsFocusedRef = useRef(false);

  const VWAP_ANCHOR_OPTIONS = [
    { value: 'session', label: 'Session (Harian UTC)' },
    { value: 'week', label: 'Week (Mingguan)' },
    { value: 'month', label: 'Month (Bulanan)' },
  ];

  useEffect(() => {
    setActiveTab(
      instance.id === 'bb_4smma'
        ? 'bollinger'
        : instance.id === 'stochastic'
          ? 'parameter'
          : instance.id === 'market_structure_smc'
            ? 'smc_params'
            : instance.id === 'volume_profile'
              ? 'vp_params'
              : instance.id === 'vwap'
                ? 'vwap_params'
                : instance.id === 'horizontal_lines'
                  ? 'q_param'
                  : instance.id === 'trm_array'
                    ? 'trm_b'
                    : QUANT_IDS.has(instance.id)
                      ? 'q_param'
                      : 'sqz_a'
    );
    setParamErr(null);
  }, [instance.instanceId, instance.id]);

  useEffect(() => {
    if (!isLevelsFocusedRef.current) {
      const next = String(instance.params.stochLevels ?? '20, 80, 50');
      setLevelsDraft(next);
      levelsDraftRef.current = next;
    }
  }, [instance.id, instance.params.stochLevels]);

  const p = instance.params;

  const setField = (key: string, val: number | boolean | string) => {
    const patchRes = validateIndicatorParamPatch(instance.id, { [key]: val });
    if (!patchRes.ok) {
      setParamErr(patchRes.error);
      return;
    }
    setParamErr(null);
    onUpdate(patchRes.value);
  };

  const renderNumberField = (
    key: string,
    label: string,
    min: number,
    max: number,
    step = 1
  ) => (
    <div key={key} className="flex flex-wrap items-center justify-between gap-3 py-2">
      <div className="min-w-0">
        <div className="text-base font-medium text-stone-200">{label}</div>
        <div className="text-xs text-stone-500 font-mono mt-0.5">
          Range: {min} – {max}
        </div>
      </div>
      <LargeNumericInput
        value={Number(p[key] ?? min)}
        min={min}
        max={max}
        step={step}
        onCommit={(nextVal) => setField(key, nextVal)}
        onValidationError={setParamErr}
        registerFlusher={registerFlusher}
      />
    </div>
  );

  const renderSelectField = (
    key: string,
    label: string,
    options: Array<{ value: string; label: string }>
  ) => (
    <label key={key} className="flex flex-wrap items-center justify-between gap-3 py-2">
      <span className="text-base font-medium text-stone-200">{label}</span>
      <select
        value={String(p[key] ?? options[0]?.value ?? '')}
        onChange={(e) => setField(key, e.target.value)}
        className="w-full sm:w-64 h-14 px-4 rounded-xl bg-[#0B0B0D] border border-white/[0.16] text-[#F2F0EB] text-base font-medium focus:outline-none focus:border-[#EAB354]"
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value} className="bg-[#0F0F12] text-[#F2F0EB]">
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );

  const renderToggle = (
    key: string,
    label: string,
    hint: string,
    defaultVal = false
  ) => (
    <label
      key={key}
      className="flex items-center justify-between gap-4 min-h-[56px] py-3 px-3 -mx-3 rounded-xl hover:bg-white/[0.03] active:bg-white/[0.06] transition-colors cursor-pointer"
    >
      <div>
        <div className="text-base font-medium text-stone-200">{label}</div>
        {hint && <div className="text-xs sm:text-sm text-stone-500 mt-0.5">{hint}</div>}
      </div>
      <input
        type="checkbox"
        checked={Boolean(p[key] ?? defaultVal)}
        onChange={(e) => setField(key, e.target.checked)}
        className="w-7 h-7 accent-[#D99B38] rounded-lg cursor-pointer shrink-0"
      />
    </label>
  );

  const renderColorOnlyRow = (colorKey: string, label: string, fallback: string) => (
    <div key={colorKey} className="flex items-center justify-between gap-3 py-2">
      <span className="text-base font-medium text-stone-200">{label}</span>
      <input
        type="color"
        value={String(p[colorKey] ?? fallback)}
        onChange={(e) => setField(colorKey, e.target.value)}
        className="w-16 h-11 p-1 rounded-xl bg-[#0B0B0D] border border-white/[0.16] cursor-pointer shrink-0"
      />
    </div>
  );

  const isSqueeze = instance.id === 'squeeze_momentum';
  const isTrmArray = instance.id === 'trm_array';
  const isBbSmma = instance.id === 'bb_4smma';

  const smmaGroups = [
    {
      title: 'SMMA 21',
      showKey: 'showSMMA21',
      lenKey: 'smma21Length',
      colorKey: 'smma21Color',
      widthKey: 'smma21Width',
      defaultLen: 21,
      defaultColor: '#FFEB3B',
    },
    {
      title: 'SMMA 50',
      showKey: 'showSMMA50',
      lenKey: 'smma50Length',
      colorKey: 'smma50Color',
      widthKey: 'smma50Width',
      defaultLen: 50,
      defaultColor: '#2196F3',
    },
    {
      title: 'SMMA 100',
      showKey: 'showSMMA100',
      lenKey: 'smma100Length',
      colorKey: 'smma100Color',
      widthKey: 'smma100Width',
      defaultLen: 100,
      defaultColor: '#FF9800',
    },
    {
      title: 'SMMA 200',
      showKey: 'showSMMA200',
      lenKey: 'smma200Length',
      colorKey: 'smma200Color',
      widthKey: 'smma200Width',
      defaultLen: 200,
      defaultColor: '#FF5252',
    },
  ] as const;

  const isQuant = QUANT_IDS.has(instance.id) || instance.id === 'horizontal_lines';

  const buildQuantRow = (key: string): React.ReactNode => {
    const spec = INDICATOR_PARAM_SPECS[key];
    if (!spec) return null;
    const label = quantParamLabel(key);
    switch (spec.kind) {
      case 'int':
        return renderNumberField(key, label, spec.min, spec.max, 1);
      case 'float':
        return renderNumberField(key, label, spec.min, spec.max, 0.01);
      case 'boolean':
        return renderToggle(key, label, '', spec.defaultValue);
      case 'color':
        return renderColorOnlyRow(key, label, spec.defaultValue);
      case 'enum': {
        const labels = quantEnumLabels(key);
        const opts = spec.allowed.map((v) => ({ value: v, label: labels?.[v] ?? v }));
        return renderSelectField(key, label, opts);
      }
      case 'levelsAny':
        if (key === 'hlLevels') {
          return (
            <div key={key} className="py-2 space-y-1">
              <div className="text-base font-medium text-stone-200">{label}</div>
              <div className="text-xs text-stone-500 font-mono">
                Input angka level garis horizontal (harga bebas) · maks {HL_MAX_LEVELS} level
              </div>
              <HlLevelsEditor
                levels={parseHlLevels(p[key])}
                onCommitLevels={(s) => setField('hlLevels', s)}
                onValidationError={setParamErr}
                registerFlusher={registerFlusher}
              />
            </div>
          );
        }
        return (
          <div key={key} className="flex flex-wrap items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="text-base font-medium text-stone-200">{label}</div>
              <div className="text-xs text-stone-500 font-mono mt-0.5">Angka dipisah koma · maks 10 level</div>
            </div>
            <input
              type="text"
              value={String(p[key] ?? spec.defaultValue)}
              onChange={(e) => setField(key, e.target.value)}
              className="w-full sm:w-56 h-12 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.16] text-[#F2F0EB] text-sm font-mono focus:outline-none focus:border-[#EAB354]"
            />
          </div>
        );
      case 'ranges':
        return (
          <div key={key} className="py-2 space-y-1">
            <div className="text-base font-medium text-stone-200">{label}</div>
            <div className="text-xs text-stone-500 font-mono">Gunakan format bawah:atas;contoh 0:30;70:100 · maksimal 6 zona</div>
            <input
              type="text"
              value={String(p[key] ?? spec.defaultValue)}
              onChange={(e) => setField(key, e.target.value)}
              placeholder="0:30;70:100"
              className="w-full h-12 px-3 rounded-xl bg-[#0B0B0D] border border-white/[0.16] text-[#F2F0EB] text-sm font-mono focus:outline-none focus:border-[#EAB354]"
            />
          </div>
        );
      default:
        return null;
    }
  };

  const quantParamRows = isQuant
    ? Array.from(INDICATOR_ALLOWED_KEYS[instance.id])
        .filter((k) => quantParamGroup(k) === 'param')
        .map(buildQuantRow)
    : [];
  const quantStyleRows = isQuant
    ? Array.from(INDICATOR_ALLOWED_KEYS[instance.id])
        .filter((k) => quantParamGroup(k) === 'style')
        .map(buildQuantRow)
    : [];

  const tabs = useMemo(() => {
    if (instance.id === 'squeeze_momentum') {
      return [
        { id: 'sqz_a', label: 'TRM Candles' },
        { id: 'sqz_gaya', label: 'Gaya & Warna' },
        { id: 'visibilitas', label: 'Visibilitas' },
      ];
    }
    if (instance.id === 'trm_array') {
      return [
        { id: 'trm_b', label: 'TRM Array' },
        { id: 'trm_gaya', label: 'Warna Array' },
        { id: 'visibilitas', label: 'Visibilitas' },
      ];
    }
    if (instance.id === 'stochastic') {
      return [
        { id: 'parameter', label: 'PARAMETER' },
        { id: 'gaya', label: 'GAYA' },
        { id: 'level', label: 'LEVEL' },
        { id: 'visibilitas', label: 'Visibilitas' },
      ];
    }
    if (instance.id === 'market_structure_smc') {
      return [
        { id: 'smc_params', label: 'ZONA SnR' },
        { id: 'smc_gaya', label: 'GAYA & WARNA' },
        { id: 'visibilitas', label: 'VISIBILITAS' },
      ];
    }
    if (instance.id === 'volume_profile') {
      return [
        { id: 'vp_params', label: 'PARAMETER' },
        { id: 'vp_gaya', label: 'GAYA & WARNA' },
        { id: 'visibilitas', label: 'VISIBILITAS' },
      ];
    }
    if (instance.id === 'vwap') {
      return [
        { id: 'vwap_params', label: 'PARAMETER' },
        { id: 'vwap_gaya', label: 'GAYA & WARNA' },
        { id: 'visibilitas', label: 'VISIBILITAS' },
      ];
    }
    if (instance.id === 'horizontal_lines') {
      return [
        { id: 'q_param', label: 'LEVEL HARGA' },
        { id: 'q_style', label: 'GAYA & WARNA' },
        { id: 'visibilitas', label: 'Visibilitas' },
      ];
    }
    if (QUANT_IDS.has(instance.id)) {
      return [
        { id: 'q_param', label: 'PARAMETER' },
        { id: 'q_style', label: 'GAYA & WARNA' },
        { id: 'visibilitas', label: 'Visibilitas' },
      ];
    }
    return [
      { id: 'bollinger', label: 'Bollinger' },
      { id: 'smma', label: '4 SMMA' },
      { id: 'visibilitas', label: 'Visibilitas' },
    ];
  }, [instance.id]);

  const commitOscLevels = React.useCallback(() => {
    if (instance.id === 'stochastic') {
      const patchRes = validateIndicatorParamPatch('stochastic', {
        stochLevels: levelsDraftRef.current,
      });
      if (!patchRes.ok) {
        setParamErr(patchRes.error);
        const reverted = String(instance.params.stochLevels ?? '20, 80, 50');
        setLevelsDraft(reverted);
        levelsDraftRef.current = reverted;
        return;
      }
      setParamErr(null);
      const cleanVal = String(patchRes.value.stochLevels);
      setLevelsDraft(cleanVal);
      levelsDraftRef.current = cleanVal;
      if (cleanVal !== String(instance.params.stochLevels ?? '20, 80, 50')) {
        onUpdate(patchRes.value);
      }
      return;
    }
  }, [instance.id, instance.params.stochLevels, onUpdate]);

  useEffect(() => {
    if (instance.id !== 'stochastic') {
      return;
    }
    return registerFlusher(commitOscLevels);
  }, [instance.id, registerFlusher, commitOscLevels]);

  return (
    <div className="space-y-5">
      <div
        className={`grid gap-1.5 p-1.5 rounded-xl bg-[#0B0B0D] border border-white/[0.08] text-sm font-semibold ${
          tabs.length >= 6
            ? 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4'
            : tabs.length === 5
              ? 'grid-cols-2 sm:grid-cols-5'
              : tabs.length === 4
                ? 'grid-cols-2 sm:grid-cols-4'
                : 'grid-cols-2 sm:grid-cols-3'
        }`}
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              onFlushDrafts();
              setActiveTab(tab.id);
            }}
            className={`min-h-[44px] rounded-lg transition-colors text-center px-2 ${
              activeTab === tab.id
                ? 'bg-[#D99B38]/18 text-[#F5C970] border border-[#EAB354]/40'
                : 'text-stone-400 hover:text-stone-200 hover:bg-white/[0.05] border border-transparent'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {paramErr && (
        <div className="px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
          {paramErr}
        </div>
      )}

      {activeTab === 'sqz_a' && isSqueeze && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              TRM MOMENTUM CANDLES – 350 BAR ENGINE
            </div>
            {renderToggle(
              'sqzAEnabled',
              'Enable Momentum Candles Panel',
              'Aktifkan panel Momentum Candles dengan engine TRM Candles miliknya sendiri (maksimal 350 candle). TRM Array adalah indikator terpisah dengan engine dan setelannya sendiri.',
              true
            )}
            {renderNumberField('sqzALength', 'TRM Length', 2, 350, 1)}
            {renderNumberField('sqzABbMult', 'BB Multiplier', 0.1, 20, 0.1)}
            {renderNumberField('sqzAKcMult', 'KC Multiplier', 0.1, 20, 0.1)}
            {renderNumberField('sqzAMaLength', 'Step MA Length', 1, 350, 1)}
            {renderNumberField('sqzAStepAtrFactor', 'Step ATR Factor', 0.001, 5, 0.01)}
          </div>

          <div className="pt-4 border-t border-white/[0.06] space-y-1.5">
            <div className="text-xs font-semibold tracking-wider text-stone-400 mb-1">
              KOMPONEN PLOT &amp; STRUKTUR
            </div>
            {renderToggle('sqzAShowMomentumCandles', 'Show Momentum Candles', 'Tampilkan candle sintetis yang mengikuti OHLC momentum di panel terpisah. High selalu > 0 dan Low selalu < 0.', true)}
            {renderNumberField('sqzACandleWickFactor', 'Wick / Body Ratio', 0, 1, 0.02)}
            {renderNumberField('sqzAMinimumWickFactor', 'Minimum Wick Ratio', 0, 0.5, 0.01)}
            {renderNumberField('sqzACandleBodyTransparency', 'Body Transparency (%)', 0, 85, 1)}
            {renderNumberField('sqzACandleWickTransparency', 'Wick Transparency (%)', 0, 85, 1)}
            {renderNumberField('sqzACandleBorderTransparency', 'Border Transparency (%)', 0, 85, 1)}
            {renderToggle('sqzAShowStepLine', 'Show Step Line', 'Tampilkan garis step line terkuantisasi ATR', true)}
            {renderToggle('sqzAShowMA', 'Show MA', 'Tampilkan Moving Average dari Step Line', true)}
            {renderToggle('sqzAShowSqueezeDots', 'Show Squeeze Dots', 'Tampilkan titik Squeeze ON/OFF/Neutral di baseline', true)}
            {renderToggle(
              'sqzAShowZigZag',
              'ZigZag – Center-Line Touch',
              'Konfirmasi pivot saat nilai momentum aktual menyentuh atau melintasi garis tengah 0. Wick sintetis tidak memicu pivot.',
              true
            )}
            {renderToggle(
              'sqzAShowMarketStructure',
              'Show Market Structure',
              'Tampilkan garis Swing High/Low, label HH/LH/HL/LL, serta sinyal BOS & CHoCH pada panel SQZ',
              true
            )}
          </div>
        </div>
      )}

      {activeTab === 'trm_b' && isTrmArray && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              TRM ARRAY – LIQUID GLASS PRICE OVERLAY (INDEPENDEN)
            </div>
            {renderToggle('trmEnabled', 'Enable TRM Array', 'Tampilkan area momentum Liquid Glass HD (500 candle) pada chart harga dengan engine TRM Array independen.', true)}
            {renderNumberField('trmLength', 'TRM Array Length', 2, 500, 1)}
            {renderNumberField('trmBbMult', 'BB Multiplier Array', 0.1, 20, 0.1)}
            {renderNumberField('trmKcMult', 'KC Multiplier Array', 0.1, 20, 0.1)}
            {renderNumberField('trmHeightAtr', 'Array Height (ATR)', 0.05, 1.5, 0.05)}
            {renderNumberField('trmOpacity', 'Array Fill Opacity', 0, 1, 0.01)}
            {renderNumberField('trmSmoothing', 'Momentum Smoothing', 1, 20, 1)}
            {renderNumberField('trmSensitivity', 'Momentum Sensitivity', 0.5, 12, 0.5)}
            {renderNumberField('trmMinimumStrength', 'Minimum Wave Strength', 0, 0.75, 0.05)}
          </div>

          <div className="pt-4 border-t border-white/[0.06] space-y-1.5">
            <div className="text-xs font-semibold tracking-wider text-stone-400 mb-1">
              EFEK KACA, KILAP &amp; HIGHLIGHT HD
            </div>
            {renderToggle('trmShowHighlights', 'Show Glass Highlights', 'Tampilkan pantulan kilap specular HD pada permukaan array.', true)}
            {renderColorOnlyRow('trmHighlightColor', 'Highlight Color', '#FFFFFF')}
            {renderNumberField('trmHighlightOpacity', 'Highlight Opacity', 0, 1, 0.05)}
            {renderToggle('trmShowGlow', 'Show Outer Glow', 'Tampilkan halo cahaya terang pada kontur array.', true)}
          </div>
        </div>
      )}

      {activeTab === 'trm_gaya' && isTrmArray && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold tracking-wider text-stone-400 mb-1">
              WARNA TONE TRM ARRAY (HD &amp; TERANG)
            </div>
            {renderColorOnlyRow('trmBullStrongColor', 'Bull Strong', '#00FFD1')}
            {renderColorOnlyRow('trmBullWeakColor', 'Bull Weak', '#9EFFF0')}
            {renderColorOnlyRow('trmBearStrongColor', 'Bear Strong', '#FF2E6E')}
            {renderColorOnlyRow('trmBearRecoveryColor', 'Bear Recovery', '#FFC857')}
            {renderColorOnlyRow('trmNeutralColor', 'Neutral', '#C2D8FF')}
          </div>
        </div>
      )}

      {activeTab === 'sqz_gaya' && isSqueeze && (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold tracking-wider text-stone-400 mb-1">
              WARNA ZIGZAG &amp; MARKET STRUCTURE
            </div>
            {renderColorOnlyRow('sqzAZigZagColor', 'Garis ZigZag', '#D4C4FF')}
            {renderColorOnlyRow('sqzASwingHighColor', 'Swing High (> 0)', '#FF6688')}
            {renderColorOnlyRow('sqzASwingLowColor', 'Swing Low (< 0)', '#28E0B5')}
            {renderNumberField('sqzAZigZagWidth', 'Tebal Garis ZigZag (pixel)', 0.5, 5, 0.1)}
            {renderNumberField('sqzAStepLineWidth', 'Tebal Garis Step Momentum (pixel)', 1, 5, 1)}
            {renderNumberField('sqzAMaLineWidth', 'Tebal Garis MA Momentum (pixel)', 1, 5, 1)}
          </div>

          <div className="pt-4 border-t border-white/[0.06] space-y-1.5">
            <div className="text-xs font-semibold tracking-wider text-stone-400 mb-1">
              WARNA MOMENTUM &amp; GARIS SQZ A
            </div>
            {renderColorOnlyRow('sqzABullStrongColor', 'Bull Strong', '#00E6B2')}
            {renderColorOnlyRow('sqzABullWeakColor', 'Bull Weak', '#8AF7E1')}
            {renderColorOnlyRow('sqzABearStrongColor', 'Bear Strong', '#FF527A')}
            {renderColorOnlyRow('sqzABearRecoveryColor', 'Bear Recovery', '#FFB86B')}
            {renderColorOnlyRow('sqzANeutralColor', 'Neutral', '#A9BCE0')}
            {renderColorOnlyRow('sqzAStepColor', 'Step Line', '#55E8F2')}
            {renderColorOnlyRow('sqzAMaColor', 'MA Line', '#FFD889')}
            {renderColorOnlyRow('sqzASqueezeOnColor', 'Squeeze ON Dot', '#FF527A')}
            {renderColorOnlyRow('sqzASqueezeOffColor', 'Squeeze OFF Dot', '#00E6B2')}
            {renderColorOnlyRow('sqzASqueezeNeutralColor', 'Squeeze Neutral Dot', '#A9BCE0')}
          </div>
        </div>
      )}

      {activeTab === 'bollinger' && isBbSmma && (
        <div className="space-y-4">
          <div className="space-y-3">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              BOLLINGER BANDS
            </div>
            {renderToggle(
              'showBB',
              'Show Bollinger Bands',
              'Tampilkan pita Upper, Basis, dan Lower Bollinger Bands pada chart',
              true
            )}
            {renderToggle('showBBUpper', 'Tampilkan Upper Band', 'Kontrol garis Upper secara mandiri.', true)}
            {renderToggle('showBBBasis', 'Tampilkan Basis / Midline', 'Kontrol garis Basis secara mandiri.', true)}
            {renderToggle('showBBLower', 'Tampilkan Lower Band', 'Kontrol garis Lower secara mandiri.', true)}
            {renderSelectField('bbSource', 'BB Source', SOURCE_OPTIONS)}
            {renderNumberField('bbLength', 'BB Length', 1, 350, 1)}
            {renderNumberField('bbMult', 'BB Multiplier', 0.1, 20, 0.1)}
            {renderNumberField('bbLineWidth', 'Line Width (default)', 1, 5, 1)}
            {renderNumberField('bbUpperWidth', 'Upper Line Width', 1, 5, 1)}
            {renderNumberField('bbBasisWidth', 'Basis Line Width', 1, 5, 1)}
            {renderNumberField('bbLowerWidth', 'Lower Line Width', 1, 5, 1)}
          </div>

          <div className="pt-4 border-t border-white/[0.06] space-y-2">
            {renderColorOnlyRow('bbUpperColor', 'Upper Color', '#2196F3')}
            {renderColorOnlyRow('bbBasisColor', 'Basis Color', '#FF9800')}
            {renderColorOnlyRow('bbLowerColor', 'Lower Color', '#2196F3')}
          </div>
        </div>
      )}

      {activeTab === 'smma' && isBbSmma && (
        <div className="space-y-4">
          <div className="space-y-3">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              SMMA GENERAL
            </div>
            {renderSelectField('smmaSource', 'SMMA Source', SOURCE_OPTIONS)}
          </div>
          {smmaGroups.map((g) => (
            <div key={g.title} className="pt-4 border-t border-white/[0.06] space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-3 cursor-pointer min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={Boolean(p[g.showKey] ?? true)}
                    onChange={(e) => setField(g.showKey, e.target.checked)}
                    className="w-6 h-6 accent-[#D99B38] rounded-md cursor-pointer shrink-0"
                  />
                  <span className="text-sm font-semibold tracking-wider text-stone-200">
                    Show {g.title}
                  </span>
                </label>
                <input
                  type="color"
                  value={String(p[g.colorKey] ?? g.defaultColor)}
                  onChange={(e) => setField(g.colorKey, e.target.value)}
                  className="w-16 h-11 p-1 rounded-xl bg-[#0B0B0D] border border-white/[0.16] cursor-pointer shrink-0"
                />
              </div>
              {renderNumberField(g.lenKey, `${g.title} Length`, 1, 350, 1)}
              {renderNumberField(g.widthKey, `${g.title} Line Width`, 1, 5, 1)}
            </div>
          ))}
        </div>
      )}

      {activeTab === 'parameter' && instance.id === 'stochastic' && (
        <div className="space-y-4">
          <div className="space-y-3">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              PARAMETER
            </div>
            {renderNumberField('stochKPeriod', 'Periode %K:', 1, 350, 1)}
            {renderNumberField('stochDPeriod', 'Periode %D:', 1, 350, 1)}
            {renderNumberField('stochSlowing', 'perlahan:', 1, 350, 1)}
            {renderSelectField('stochPriceField', 'Isian harga', STOCH_PRICE_FIELD_OPTIONS)}
            {renderSelectField('stochMaMethod', 'Metode', STOCH_MA_METHOD_OPTIONS)}
          </div>
        </div>
      )}

      {activeTab === 'gaya' && instance.id === 'stochastic' && (
        <div className="space-y-4">
          <div className="text-xs font-semibold tracking-wider text-stone-400">
            GAYA
          </div>
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-3">
              <span className="text-base font-medium text-stone-200">Utama (%K)</span>
              <input
                type="color"
                value={String(p.stochMainColor ?? '#26A69A')}
                onChange={(e) => setField('stochMainColor', e.target.value)}
                className="w-16 h-11 p-1 rounded-xl bg-[#0B0B0D] border border-white/[0.16] cursor-pointer shrink-0"
              />
            </div>
            {renderToggle('stochShowMain', 'Tampilkan Garis Utama (%K)', 'Sembunyikan hanya garis utama tanpa mematikan perhitungan.', true)}
            {renderNumberField('stochMainWidth', 'Ketebalan Utama (pixel)', 1, 5, 1)}
          </div>
          <div className="pt-4 border-t border-white/[0.06] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-base font-medium text-stone-200">Sinyal (%D)</span>
              <input
                type="color"
                value={String(p.stochSignalColor ?? '#EF4444')}
                onChange={(e) => setField('stochSignalColor', e.target.value)}
                className="w-16 h-11 p-1 rounded-xl bg-[#0B0B0D] border border-white/[0.16] cursor-pointer shrink-0"
              />
            </div>
            {renderToggle('stochShowSignal', 'Tampilkan Garis Sinyal (%D)', 'Sembunyikan hanya garis sinyal tanpa mematikan perhitungan.', true)}
            {renderNumberField('stochSignalWidth', 'Ketebalan Sinyal (pixel)', 1, 5, 1)}
          </div>
          <div className="pt-4 border-t border-white/[0.06] space-y-3">
            {renderNumberField('seriesOpacity', 'Opasitas Garis (0.05–1)', 0.05, 1, 0.05)}
            {renderToggle('showValueLabels', 'Tampilkan label nilai terakhir', 'Label nilai %K/%D pada sisi kanan panel.', false)}
          </div>
        </div>
      )}

      {activeTab === 'level' && instance.id === 'stochastic' && (
        <div className="space-y-4">
          <div className="text-xs font-semibold tracking-wider text-stone-400">
            LEVEL
          </div>
          <div className="space-y-2">
            <label className="block text-sm font-medium text-stone-200">
              Level:
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={levelsDraft}
                onFocus={() => {
                  isLevelsFocusedRef.current = true;
                }}
                onChange={(e) => {
                  setLevelsDraft(e.target.value);
                  levelsDraftRef.current = e.target.value;
                }}
                onBlur={() => {
                  isLevelsFocusedRef.current = false;
                  commitOscLevels();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    commitOscLevels();
                    e.currentTarget.blur();
                  }
                }}
                placeholder="20, 80, 50"
                className="flex-1 h-14 px-4 rounded-xl bg-[#0B0B0D] border border-white/[0.16] text-[#F2F0EB] font-mono text-lg focus:outline-none focus:border-[#EAB354]"
              />
              <span className="w-12 h-14 rounded-xl bg-[#0B0B0D] border border-white/[0.12] text-[#EAB354] flex items-center justify-center shrink-0">
                <Pencil className="w-5 h-5" />
              </span>
            </div>
            <p className="text-xs text-stone-400">
              Pisahkan level dengan koma (rentang 0 – 100), misal: <span className="font-mono text-stone-200">20, 80, 50</span>.
            </p>
          </div>
          <div className="pt-4 border-t border-white/[0.06] space-y-2">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              KETEBALAN GARIS LEVEL
            </div>
            {renderNumberField('stochLevelsWidth', 'Ketebalan Garis Level (pixel)', 1, 5, 1)}
            {renderColorOnlyRow('stochLevelsColor', 'Warna Garis Level', '#F8FAFC')}
            {renderToggle('showLevelLines', 'Tampilkan garis level', 'Aktif/nonaktif garis horizontal level.', true)}
            {renderToggle('showLevelLabels', 'Tampilkan label sumbu level', 'Tampilkan atau sembunyikan label level di sumbu.', true)}
          </div>
          <div className="pt-4 border-t border-white/[0.06] space-y-2">
            <div className="text-xs font-semibold tracking-wider text-stone-400">ZONA LEVEL</div>
            {renderToggle('levelZoneEnabled', 'Aktifkan zona level', 'Warnai rentang zona pada panel Stochastic.', true)}
            {buildQuantRow('levelZoneRanges')}
            {renderColorOnlyRow('levelZoneColor', 'Warna zona', '#38BDF8')}
            {renderNumberField('levelZoneOpacity', 'Opasitas zona (0–0.6)', 0, 0.6, 0.01)}
          </div>
        </div>
      )}

      {activeTab === 'smc_params' && instance.id === 'market_structure_smc' && (
        <div className="space-y-3">
          <div className="text-xs font-semibold tracking-wider text-stone-400">SUPPORT &amp; RESISTANCE · TEPAT 10 ZONA HORIZONTAL</div>
          {renderNumberField('snrLookback', 'Riwayat candle (maks 500)', 10, 500, 10)}
          {renderNumberField('snrGapRatio', 'Ukuran gap seragam (rasio rentang 0.01–0.08)', 0.01, 0.08, 0.005)}
          {renderNumberField('snrExtendRightBars', 'Perpanjang ke kanan (bar)', 0, 24, 1)}
          <p className="text-xs leading-relaxed text-stone-400">
            500 candle historis dibagi rata menjadi 10 segmen waktu dan 10 zona horizontal Support &amp; Resistance dengan 9 gap yang ukurannya sama persis di setiap pasangan zona. Seluruh OB, Breaker, Supply/Demand, FVG, BOS/CHoCH, dan EQH/EQL telah dihapus.
          </p>
        </div>
      )}

      {activeTab === 'smc_gaya' && instance.id === 'market_structure_smc' && (
        <div className="space-y-3">
          <div className="text-xs font-semibold tracking-wider text-stone-400">GAYA &amp; WARNA ZONA SnR</div>
          {renderToggle('snrShowLabels', 'Tampilkan label S/R', 'Tampilkan label S1..Sn, R1..Rn dan jumlah segmen tersentuh.', true)}
          {renderToggle('snrShowMidline', 'Tampilkan garis tengah', 'Tampilkan garis titik-titik tepat di tengah setiap zona.', true)}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            {renderColorOnlyRow('snrSupportColor', 'Warna Support', '#22C58B')}
            {renderColorOnlyRow('snrResistanceColor', 'Warna Resistance', '#E5484D')}
            {renderColorOnlyRow('snrNeutralColor', 'Warna Zona Aktif (S/R)', '#EAB354')}
          </div>
          <div className="border-t border-white/[0.08] pt-3 space-y-2">
            {renderNumberField('snrFillOpacity', 'Opasitas fill zona (0.04–0.65)', 0.04, 0.65, 0.02)}
            {renderNumberField('snrBorderOpacity', 'Opasitas border zona (0.15–1)', 0.15, 1, 0.05)}
            {renderNumberField('snrBorderWidth', 'Ketebalan border zona (px)', 1, 4, 1)}
          </div>
        </div>
      )}

      {activeTab === 'vp_params' && instance.id === 'volume_profile' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              VOLUME PROFILE (QUOTE NOTIONAL OHLCV)
            </div>
            {renderNumberField('vpLookback', 'Lookback Window (bar candle)', 20, 300, 1)}
            {renderNumberField('vpBinCount', 'Resolusi Bin Harga', 14, 112, 1)}
            {renderNumberField('vpLevelCount', 'Jumlah Level (1 POC + HVN)', 1, 12, 1)}
          </div>
          <div className="pt-4 border-t border-white/[0.06] space-y-1.5">
            <div className="text-xs font-semibold tracking-wider text-stone-400 mb-1">
              KOMPONEN PLOT
            </div>
            {renderToggle(
              'vpShowHistogram',
              'Tampilkan Histogram Volume',
              'Tampilkan bar distribusi quote volume di sisi kanan chart',
              true
            )}
            {renderToggle(
              'vpShowLevels',
              'Tampilkan Garis Level',
              'Master switch semua garis level POC dan node.',
              true
            )}
            {renderToggle('vpShowPoc', 'Tampilkan POC', 'Kontrol level POC secara terpisah.', true)}
            {renderToggle('vpShowNodes', 'Tampilkan Node HVN', 'Kontrol node high-volume selain POC.', true)}
            {renderToggle('vpShowLevelLabels', 'Tampilkan Label Level', 'Tampilkan atau sembunyikan teks POC/P2/P3 dan seterusnya.', true)}
          </div>
        </div>
      )}

      {activeTab === 'vp_gaya' && instance.id === 'volume_profile' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              GAYA &amp; WARNA VOLUME PROFILE
            </div>
            {renderNumberField('vpPocLineWidth', 'Tebal Garis POC (pixel)', 0.5, 6, 0.1)}
            {renderNumberField('vpNodeLineWidth', 'Tebal Garis Node HVN (pixel)', 0.5, 6, 0.1)}
            {renderNumberField('vpHistogramOpacity', 'Opasitas maksimum histogram (0.05–1)', 0.05, 1, 0.01)}
            <div className="pt-3 border-t border-white/[0.06] space-y-2">
              <div className="text-xs font-semibold tracking-wider text-stone-400">GEOMETRI PROFIL &amp; PANEL</div>
              {renderNumberField('vpProfileWidthRatio', 'Rasio lebar profil (0.10–0.38)', 0.1, 0.38, 0.01)}
              {renderNumberField('vpMinNodeDistance', 'Jarak minimum antar-node (bin)', 1, 12, 1)}
              {renderToggle('vpRelaxNodeDistance', 'Izinkan node tambahan yang lebih rapat', 'Jika aktif, algoritma dapat melonggarkan jarak untuk memenuhi jumlah level yang diminta.', true)}
              {renderNumberField('vpProfileMaxWidthRatio', 'Batas lebar terhadap panel (0.15–0.60)', 0.15, 0.6, 0.01)}
              {renderNumberField('vpProfileMinWidth', 'Lebar minimum (px)', 40, 100, 1)}
              {renderNumberField('vpProfileMaxWidth', 'Lebar maksimum (px)', 72, 300, 1)}
              {renderNumberField('vpRightPadding', 'Jarak kanan (px)', 0, 24, 1)}
              {renderNumberField('vpPanelOpacity', 'Opasitas latar panel (0–0.9)', 0, 0.9, 0.01)}
              {renderNumberField('vpBorderOpacity', 'Opasitas border panel (0–0.9)', 0, 0.9, 0.01)}
              {renderNumberField('vpLabelFontSize', 'Ukuran label (px)', 7, 16, 0.5)}
            </div>
            {renderColorOnlyRow('vpPocColor', 'Garis POC Kanonis', '#E8C67D')}
            {renderColorOnlyRow('vpNodeColor', 'Garis Node HVN (P2..P7)', '#84CFC3')}
            {renderColorOnlyRow('vpHistogramColor', 'Histogram Volume', '#7EB6C4')}
          </div>
        </div>
      )}

      {activeTab === 'vwap_params' && instance.id === 'vwap' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              VWAP ANCHOR &amp; BAND MULTIPLIER
            </div>
            {renderSelectField('vwapAnchor', 'Periode Anchor', VWAP_ANCHOR_OPTIONS)}
            {renderSelectField('vwapSource', 'Sumber Harga', SOURCE_OPTIONS)}
            {renderNumberField('vwapMult1', 'Bands Multiplier #1 (σ)', 0.1, 10, 0.1)}
            {renderNumberField('vwapMult2', 'Bands Multiplier #2 (σ)', 0.1, 10, 0.1)}
            {renderNumberField('vwapMult3', 'Bands Multiplier #3 (σ)', 0.1, 10, 0.1)}
          </div>
          <div className="pt-4 border-t border-white/[0.06] space-y-1.5">
            <div className="text-xs font-semibold tracking-wider text-stone-400 mb-1">
              PITA &amp; LABEL HARGA
            </div>
            {renderToggle('vwapShowCenter', 'Tampilkan VWAP Utama', 'Garis VWAP pusat.', true)}
            {renderToggle('vwapShowBand1', 'Tampilkan Bands #1 (±1σ)', 'Master switch band #1.', true)}
            {renderToggle('vwapShowBand1Upper', 'Tampilkan Upper Band #1', 'Garis atas band #1.', true)}
            {renderToggle('vwapShowBand1Lower', 'Tampilkan Lower Band #1', 'Garis bawah band #1.', true)}
            {renderToggle('vwapShowBand2', 'Tampilkan Bands #2 (±2σ)', 'Master switch band #2.', true)}
            {renderToggle('vwapShowBand2Upper', 'Tampilkan Upper Band #2', 'Garis atas band #2.', true)}
            {renderToggle('vwapShowBand2Lower', 'Tampilkan Lower Band #2', 'Garis bawah band #2.', true)}
            {renderToggle('vwapShowBand3', 'Tampilkan Bands #3 (±3σ)', 'Master switch band #3.', true)}
            {renderToggle('vwapShowBand3Upper', 'Tampilkan Upper Band #3', 'Garis atas band #3.', true)}
            {renderToggle('vwapShowBand3Lower', 'Tampilkan Lower Band #3', 'Garis bawah band #3.', true)}
            {renderToggle('vwapShowFill', 'Tampilkan Band Fill', 'Arsiran transparan halus di dalam pita VWAP', true)}
            {renderToggle('vwapShowPriceLabels', 'Label Harga Sumbu Kanan', 'Tampilkan badge harga VWAP & pita di sumbu kanan', true)}
          </div>
        </div>
      )}

      {activeTab === 'vwap_gaya' && instance.id === 'vwap' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold tracking-wider text-stone-400">
              GAYA &amp; WARNA VWAP
            </div>
            {renderNumberField('vwapLineWidth', 'Ketebalan Garis VWAP Utama (pixel)', 1, 4, 1)}
            {renderNumberField('vwapBand1LineWidth', 'Ketebalan Garis Band #1 (pixel)', 1, 4, 1)}
            {renderNumberField('vwapBand2LineWidth', 'Ketebalan Garis Band #2 (pixel)', 1, 4, 1)}
            {renderNumberField('vwapBand3LineWidth', 'Ketebalan Garis Band #3 (pixel)', 1, 4, 1)}
            {renderNumberField('vwapFillOpacity', 'Band Fill Opacity (0–0.5)', 0, 0.5, 0.01)}
            {renderColorOnlyRow('vwapColor', 'Garis VWAP Utama', '#FFD166')}
            {renderColorOnlyRow('vwapBand1Color', 'Pita #1 (±1σ)', '#00E6B2')}
            {renderColorOnlyRow('vwapBand2Color', 'Pita #2 (±2σ)', '#8AF7E1')}
            {renderColorOnlyRow('vwapBand3Color', 'Pita #3 (±3σ)', '#FF527A')}
          </div>
        </div>
      )}

      {activeTab === 'q_param' && isQuant && (
        <div className="space-y-1.5">
          {quantParamRows}
        </div>
      )}

      {activeTab === 'q_style' && isQuant && (
        <div className="space-y-1.5">
          {quantStyleRows}
        </div>
      )}

      {activeTab === 'visibilitas' && (
        <div className="space-y-3.5">
          <label className="flex items-center justify-between gap-4 min-h-[56px] py-3 px-3 -mx-3 rounded-xl hover:bg-white/[0.03] active:bg-white/[0.06] cursor-pointer">
            <div>
              <div className="text-base font-medium text-stone-200">
                Tampilkan Indikator
              </div>
              <div className="text-xs sm:text-sm text-stone-500 mt-0.5">
                Aktifkan atau sembunyikan {getCanonicalIndicatorName(instance)}
              </div>
            </div>
            <input
              type="checkbox"
              checked={instance.visible}
              onChange={onToggleVisibility}
              className="w-7 h-7 accent-[#D99B38] rounded-lg cursor-pointer shrink-0"
            />
          </label>
        </div>
      )}
    </div>
  );
};
