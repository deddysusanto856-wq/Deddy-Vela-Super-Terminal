import assert from 'node:assert/strict';
import {
  drawingDocumentStorageKey,
  loadDrawingDocument,
  loadOrAdoptDrawingDocument,
  saveDrawingDocument,
  type DrawingStorage,
} from '../src/vela/drawingPersistence';

class MemoryStorage implements DrawingStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const storage = new MemoryStorage();
const btcDocument = {
  version: 1,
  drawings: [{ id: 'btc-line', type: 'trendline', anchors: [{ time: 1, price: 10 }, { time: 2, price: 20 }] }],
};
const ethDocument = {
  version: 1,
  drawings: [{ id: 'eth-box', type: 'box', anchors: [{ time: 3, price: 30 }, { time: 4, price: 40 }] }],
};

assert.equal(
  drawingDocumentStorageKey(' binance:btcusdt '),
  drawingDocumentStorageKey('BINANCE:BTCUSDT'),
  'market identifiers should normalize consistently',
);
assert.notEqual(
  drawingDocumentStorageKey('BINANCE:BTCUSDT'),
  drawingDocumentStorageKey('BINANCE:ETHUSDT'),
  'each symbol must have an isolated storage key',
);
assert.equal(saveDrawingDocument(storage, 'BINANCE:BTCUSDT', btcDocument), true);
assert.equal(saveDrawingDocument(storage, 'BINANCE:ETHUSDT', ethDocument), true);
assert.deepEqual(loadDrawingDocument(storage, 'binance:btcusdt'), btcDocument);
assert.deepEqual(loadDrawingDocument(storage, 'BINANCE:ETHUSDT'), ethDocument);

const legacyDocument = {
  version: 1,
  drawings: [{ id: 'legacy-line', type: 'trendline', anchors: [{ time: 5, price: 50 }, { time: 6, price: 60 }] }],
};
assert.deepEqual(
  loadOrAdoptDrawingDocument(storage, 'BINANCE:SOLUSDT', legacyDocument),
  legacyDocument,
  'the existing Vela document should be retained for the first symbol-specific migration',
);
assert.deepEqual(
  loadDrawingDocument(storage, 'BINANCE:SOLUSDT'),
  legacyDocument,
  'the adopted legacy document should be persisted for subsequent reloads',
);
assert.deepEqual(
  loadOrAdoptDrawingDocument(storage, 'BINANCE:BTCUSDT', legacyDocument),
  btcDocument,
  'an existing per-symbol document must take precedence over the legacy fallback',
);

storage.setItem(drawingDocumentStorageKey('BINANCE:BTCUSDT')!, '{broken json');
assert.equal(loadDrawingDocument(storage, 'BINANCE:BTCUSDT'), null, 'corrupt state must fail closed');
assert.equal(saveDrawingDocument(storage, '', btcDocument), false, 'empty symbols must not write data');

console.log('PASS: drawing documents are isolated by symbol and invalid storage is handled safely');
