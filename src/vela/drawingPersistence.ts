export interface DrawingStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const DRAWING_DOCUMENT_PREFIX = 'deddy-st-vela-drawings-v1';

export function drawingDocumentStorageKey(symbol: string): string | null {
  const normalized = symbol.trim().toUpperCase();
  if (!normalized || normalized.length > 200) return null;
  return `${DRAWING_DOCUMENT_PREFIX}:${encodeURIComponent(normalized)}`;
}

/** Read the native drawing document assigned to one market symbol. */
export function loadDrawingDocument(storage: DrawingStorage, symbol: string): unknown | null {
  const key = drawingDocumentStorageKey(symbol);
  if (!key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** Save the native Vela document separately from every other chart symbol. */
export function saveDrawingDocument(
  storage: DrawingStorage,
  symbol: string,
  document: unknown,
): boolean {
  const key = drawingDocumentStorageKey(symbol);
  if (!key) return false;
  try {
    const serialized = JSON.stringify(document);
    if (typeof serialized !== 'string') return false;
    storage.setItem(key, serialized);
    return true;
  } catch {
    // Local storage can be unavailable or full; chart drawing interactions remain usable.
    return false;
  }
}

/**
 * Adopt the existing Vela document the first time a symbol gets its own key.
 * This migrates legacy workspace drawings instead of replacing them with an empty
 * document on the first load after the per-symbol storage model is introduced.
 */
export function loadOrAdoptDrawingDocument(
  storage: DrawingStorage,
  symbol: string,
  existingDocument: unknown,
): unknown {
  const saved = loadDrawingDocument(storage, symbol);
  if (saved !== null) return saved;
  saveDrawingDocument(storage, symbol, existingDocument);
  return existingDocument;
}
