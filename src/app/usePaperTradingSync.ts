import { useCallback, useEffect, useMemo, useRef } from 'react';
import { fetch24hrTicker, fetchKlines, saveBackupCandles } from '../services/binanceApi';
import { fetchFinCandles, fetchFinQuote } from '../services/financialAdapters';
import { findFinInstrument, type FinSourceId } from '../services/financialSources';
import {
  advanceOrderEnvelopeTracker,
  createOrderEnvelopeTracker,
  evaluateAutoTriggers,
  getPaperAssetKey,
  type OrderPriceEnvelope,
} from '../services/paperTradingEngine';
import { settleLocalPaperOrdersBatch } from '../services/localWorkspaceDb';
import type { Candle, MarketType } from '../types/market';
import type { useTerminalShellState } from './useTerminalShellState';
import type { usePaperTradingState } from './usePaperTradingState';
import type { useAccountWorkspaceState } from './useAccountWorkspaceState';

type ShellApi = ReturnType<typeof useTerminalShellState>;
type PaperApi = ReturnType<typeof usePaperTradingState>;
type AccountApi = ReturnType<typeof useAccountWorkspaceState>;

export interface PaperTradingSyncDeps {
  shell: ShellApi;
  paper: PaperApi;
  account: AccountApi;
  /** Computed in App between the account-actions hook and this hook (original block order). */
  isLocalSignedIn: boolean;
  hasMatchedCandles: boolean;
  hasVerifiedTickerPrice: boolean;
  hasVerifiedCandlesPrice: boolean;
  currentPrice: number;
}

/**
 * Paper-trading live sync: candle backup persistence, memory+local commit echo,
 * synchronous auto SL/TP/LIQ evaluator, verified price ingestion and the
 * off-chart open-position poller.
 */
export function usePaperTradingSync(deps: PaperTradingSyncDeps): void {
  const { shell, paper, account } = deps;
  const {
    symbol,
    market,
    timeframe,
    candles,
    candlesRef,
    finInstrument,
  } = shell;
  const activeSourceId = finInstrument?.sourceId;
  const {
    paperBalance,
    paperInitialBalance,
    paperOrders,
    paperLivePrices,
    setPaperBalance,
    setPaperLivePrices,
    setPaperOrders,
    commitPaperMemoryAndLocal,
    latestPaperRef,
    openOrdersCacheRef,
    settlingPaperIdsRef,
    recentlySettledOrdersRef,
    postEntryEnvelopesRef,
    latestCandlesMetaRef,
    latestPaperLivePricesRef,
    paperPriceUpdatedAtRef,
    paperLiveStateSyncAtRef,
    lastPaperEvalRunAtRef,
    hasHydratedIdbRef,
    guestMutatedBeforeIdbRef,
    evaluateAndSettlePaperOrdersSyncRef,
    enqueuePaperWrite,
    persistPaperLocal,
  } = paper;
  const { user, setSyncStatus, setSyncError, setLocalNotice, latestUserRef } = account;
  const {
    isLocalSignedIn,
    hasMatchedCandles,
    hasVerifiedTickerPrice,
    hasVerifiedCandlesPrice,
    currentPrice,
  } = deps;
  // Persist active OHLC changes to IndexedDB/localStorage at a bounded cadence.
  // This covers live WebSocket updates as well as completed candles without
  // writing synchronously into localStorage on every market tick.
  const lastCandlePersistAtRef = useRef(0);
  useEffect(() => {
    if (!hasMatchedCandles || finInstrument) return;
    const elapsed = Date.now() - lastCandlePersistAtRef.current;
    const delay = Math.max(0, 3_000 - elapsed);
    // Read the live candle array from the ref inside the timer instead of keeping
    // `candles` in deps – otherwise this effect re-scheduled itself on every tick.
    const timer = window.setTimeout(() => {
      const snapshot = candlesRef.current;
      if (snapshot.length === 0) return;
      saveBackupCandles(symbol, timeframe, market, snapshot);
      lastCandlePersistAtRef.current = Date.now();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [hasMatchedCandles, symbol, timeframe, market, finInstrument]);

  // Always keep Memory (RAM) + Local (IndexedDB unlimited + compact localStorage) synchronized
  useEffect(() => {
    if (!hasHydratedIdbRef.current && !guestMutatedBeforeIdbRef.current) return;
    const scopeKey = isLocalSignedIn && user ? user.uid : undefined;
    commitPaperMemoryAndLocal(paperBalance, paperInitialBalance, paperOrders, scopeKey);
  }, [isLocalSignedIn, user, paperBalance, paperInitialBalance, paperOrders, commitPaperMemoryAndLocal]);

  // Core synchronous + effect-driven auto SL/TP/LIQ trigger evaluator (captures live ticks AND post-entry wicks)
  const evaluateAndSettlePaperOrdersSync = useCallback(
    (feedUpdate?: {
      assetKey: string;
      price?: number;
      updatedAtMs?: number;
      candleBars?: ReadonlyArray<Candle>;
    }) => {
      const snap = latestPaperRef.current;
      // Cache the status==='open' filter keyed by the orders array identity: the full
      // history can hold thousands of orders and re-filtering it on every tick was O(n)
      // per trade message.
      const ordersSnapshot = snap.orders;
      let cachedOpen = openOrdersCacheRef.current;
      if (cachedOpen.source !== ordersSnapshot) {
        cachedOpen = {
          source: ordersSnapshot,
          open: ordersSnapshot.filter((o) => o.status === 'open'),
        };
        openOrdersCacheRef.current = cachedOpen;
      }
      const openOrders = cachedOpen.open.filter(
        (o) =>
          o.status === 'open' &&
          !settlingPaperIdsRef.current.has(o.orderId) &&
          !recentlySettledOrdersRef.current.has(o.orderId)
      );
      if (openOrders.length === 0) return;

      const openIdSet = new Set(openOrders.map((o) => o.orderId));
      for (const trackedId of postEntryEnvelopesRef.current.keys()) {
        if (!openIdSet.has(trackedId)) {
          postEntryEnvelopesRef.current.delete(trackedId);
        }
      }

      const nowMs = Date.now();
      const chartMeta = latestCandlesMetaRef.current;
      const envelopeMap: Record<string, OrderPriceEnvelope> = {};

      for (const order of openOrders) {
        const assetKey = getPaperAssetKey(order.symbol, order.market, order.sourceId);
        let tracker = postEntryEnvelopesRef.current.get(order.orderId);
        if (!tracker) {
          const matchingChartTail =
            chartMeta.assetKey === assetKey && chartMeta.candles.length > 0
              ? chartMeta.candles[chartMeta.candles.length - 1]
              : null;
          tracker = createOrderEnvelopeTracker(
            order.orderId,
            order.entryPrice,
            order.openedAtMs,
            matchingChartTail && Number(matchingChartTail.time) * 1000 <= order.openedAtMs
              ? matchingChartTail
              : null
          );
          postEntryEnvelopesRef.current.set(order.orderId, tracker);
        }
        const barsForOrder: Candle[] = [];
        if (feedUpdate?.assetKey === assetKey && feedUpdate.candleBars && feedUpdate.candleBars.length > 0) {
          barsForOrder.push(...feedUpdate.candleBars);
        } else if (chartMeta.assetKey === assetKey && chartMeta.candles.length > 0) {
          const tailStart = Math.max(0, chartMeta.candles.length - 8);
          for (let i = tailStart; i < chartMeta.candles.length; i++) {
            barsForOrder.push(chartMeta.candles[i]);
          }
        }

        const livePx =
          feedUpdate?.assetKey === assetKey &&
          typeof feedUpdate.price === 'number' &&
          Number.isFinite(feedUpdate.price) &&
          feedUpdate.price > 0
            ? feedUpdate.price
            : latestPaperLivePricesRef.current[assetKey];
        const evtMs =
          (feedUpdate?.assetKey === assetKey ? feedUpdate.updatedAtMs : undefined) ??
          paperPriceUpdatedAtRef.current[assetKey] ??
          nowMs;

        const env = advanceOrderEnvelopeTracker(tracker, {
          livePrice: livePx,
          eventTimeMs: evtMs,
          candleBars: barsForOrder,
        });
        if (env) {
          envelopeMap[order.orderId] = env;
        }
      }

      const { triggeredClosed } = evaluateAutoTriggers(
        openOrders,
        latestPaperLivePricesRef.current,
        nowMs,
        paperPriceUpdatedAtRef.current,
        envelopeMap,
        latestPaperRef.current.balance
      );
      if (triggeredClosed.length === 0) return;

      const closedMap = new Map(triggeredClosed.map((c) => [c.orderId, c]));
      for (const c of triggeredClosed) {
        settlingPaperIdsRef.current.add(c.orderId);
        recentlySettledOrdersRef.current.set(c.orderId, c);
        postEntryEnvelopesRef.current.delete(c.orderId);
      }

      const pnlDelta = triggeredClosed.reduce((sum, c) => sum + c.realizedPnlUsd, 0);
      const nextBalance = Math.max(
        0,
        Number((latestPaperRef.current.balance + pnlDelta).toFixed(2))
      );

      const nextOrders = latestPaperRef.current.orders.map((o) => closedMap.get(o.orderId) ?? o);
      latestPaperRef.current = {
        ...latestPaperRef.current,
        balance: nextBalance,
        orders: nextOrders,
      };
      guestMutatedBeforeIdbRef.current = true;
      setPaperBalance(nextBalance);
      setPaperOrders(nextOrders);
      // Durability is handled centrally by the paper-commit echo effect (fires on
      // paperBalance/paperOrders changes); committing twice here serialized the
      // whole order ledger back-to-back on every auto settlement.

      const currentUser = latestUserRef.current;
      if (currentUser && currentUser.isLocalAccount) {
        const uid = currentUser.uid;
        const initBal = latestPaperRef.current.initialBalance;

        persistPaperLocal(currentUser, {
          balance: nextBalance,
          initialBalance: initBal,
          orders: triggeredClosed,
          auditAction: 'AUTO_SETTLE',
          auditDetails: `Count: ${triggeredClosed.length}`,
        });

        if (true) {
          void enqueuePaperWrite(() =>
            settleLocalPaperOrdersBatch(uid, triggeredClosed, nextBalance, initBal)
          )
            .catch(() => {
              setSyncStatus('local');
              setSyncError(null);
              setLocalNotice('Riwayat posisi belum selesai ditulis ke database lokal.');
            })
            .finally(() => {
              for (const c of triggeredClosed) {
                settlingPaperIdsRef.current.delete(c.orderId);
              }
            });
        } else {
          for (const c of triggeredClosed) {
            settlingPaperIdsRef.current.delete(c.orderId);
          }
        }
      } else {
        for (const c of triggeredClosed) {
          settlingPaperIdsRef.current.delete(c.orderId);
        }
      }
    },
    [enqueuePaperWrite, persistPaperLocal]
  );
  evaluateAndSettlePaperOrdersSyncRef.current = evaluateAndSettlePaperOrdersSync;

  // Keep verified live mark price for currently active symbol saved into paperLivePrices
  useEffect(() => {
    if (!hasVerifiedTickerPrice && !hasVerifiedCandlesPrice) return;
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) return;
    const key = getPaperAssetKey(symbol, market, activeSourceId);
    const nowMs = Date.now();
    paperPriceUpdatedAtRef.current[key] = nowMs;
    latestPaperLivePricesRef.current = {
      ...latestPaperLivePricesRef.current,
      [key]: currentPrice,
    };
    // The ref above already feeds the settlement evaluator; throttle the React
    // state copy (only consumed for modal display) to ~1Hz to avoid one extra
    // full render per live tick.
    if (nowMs - paperLiveStateSyncAtRef.current >= 1000) {
      paperLiveStateSyncAtRef.current = nowMs;
      setPaperLivePrices((prev) =>
        prev[key] === currentPrice ? prev : { ...prev, [key]: currentPrice }
      );
    }
    evaluateAndSettlePaperOrdersSync({
      assetKey: key,
      price: currentPrice,
      updatedAtMs: nowMs,
      candleBars: hasMatchedCandles ? candles.slice(-8) : undefined,
    });
  }, [
    symbol,
    market,
    activeSourceId,
    currentPrice,
    hasVerifiedTickerPrice,
    hasVerifiedCandlesPrice,
    hasMatchedCandles,
    candles,
    evaluateAndSettlePaperOrdersSync,
  ]);

  // Poll live prices & 1m wick bars for open paper positions on pairs other than the currently viewed chart
  const offChartOpenAssets = useMemo(() => {
    const activeKey = getPaperAssetKey(symbol, market, activeSourceId);
    const map = new Map<
      string,
      { key: string; symbol: string; market: MarketType; sourceId?: string; finNative?: string }
    >();
    for (const o of paperOrders) {
      if (o.status !== 'open') continue;
      const key = getPaperAssetKey(o.symbol, o.market, o.sourceId);
      if (key === activeKey) continue;
      if (!map.has(key)) {
        map.set(key, {
          key,
          symbol: o.symbol,
          market: o.market,
          sourceId: o.sourceId,
          finNative: o.finNative,
        });
      }
    }
    return Array.from(map.values());
  }, [paperOrders, symbol, market, activeSourceId]);

  const lastFinPollAtRef = useRef<Record<string, number>>({});

  useEffect(() => {
    if (offChartOpenAssets.length === 0) return;
    let active = true;
    let pollInFlight = false;
    const poll = async () => {
      if (!active || pollInFlight) return;
      pollInFlight = true;
      try {
        const nowCheck = Date.now();
        const results = await Promise.allSettled(
          offChartOpenAssets.map(async (item) => {
            if (item.sourceId && item.sourceId !== 'binance') {
              if (item.sourceId === 'worldbank' || !item.finNative) return null;
              const minIntervalMs =
                item.sourceId === 'geckoterminal' || item.sourceId === 'dexpaprika'
                  ? 30_000
                  : item.sourceId === 'yahoo' || item.sourceId === 'frankfurter' || item.sourceId === 'bankofcanada'
                    ? 20_000
                    : 8_000;
              const prevAt = lastFinPollAtRef.current[item.key] ?? 0;
              if (nowCheck - prevAt < minIntervalMs) return null;
              lastFinPollAtRef.current[item.key] = nowCheck;

              const inst = findFinInstrument(item.sourceId as FinSourceId, item.finNative);
              if (!inst) return null;
              let price = 0;
              try {
                const quote = await fetchFinQuote(inst);
                if (Number.isFinite(quote.price) && quote.price > 0) {
                  price = quote.price;
                }
              } catch {
                /* fallback to latest candle */
              }
              let bars: Candle[] = [];
              if (!Number.isFinite(price) || price <= 0) {
                try {
                  bars = await fetchFinCandles(inst, inst.tfs[0] ?? '1d', 3);
                  if (bars.length > 0) {
                    price = bars[bars.length - 1].close;
                  }
                } catch {
                  return null;
                }
              }
              if (!Number.isFinite(price) || price <= 0) return null;
              return { key: item.key, price, bars };
            }

            const [tickerRes, barsRes] = await Promise.allSettled([
              fetch24hrTicker(item.symbol, item.market),
              fetchKlines(item.symbol, '1m', item.market, 3, undefined, true),
            ]);
            const bars = barsRes.status === 'fulfilled' ? barsRes.value : [];
            let price =
              tickerRes.status === 'fulfilled' && tickerRes.value.symbol === item.symbol
                ? tickerRes.value.lastPrice
                : 0;
            if ((!Number.isFinite(price) || price <= 0) && bars.length > 0) {
              price = bars[bars.length - 1].close;
            }
            if (!Number.isFinite(price) || price <= 0) return null;
            return { key: item.key, price, bars };
          })
        );
        if (!active) return;
        const pollNowMs = Date.now();
        const updatedEntries: Array<{ key: string; price: number; bars: Candle[] }> = [];
        setPaperLivePrices((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const res of results) {
            if (
              res.status === 'fulfilled' &&
              res.value &&
              Number.isFinite(res.value.price) &&
              res.value.price > 0
            ) {
              paperPriceUpdatedAtRef.current[res.value.key] = pollNowMs;
              latestPaperLivePricesRef.current = {
                ...latestPaperLivePricesRef.current,
                [res.value.key]: res.value.price,
              };
              updatedEntries.push(res.value);
              if (next[res.value.key] !== res.value.price) {
                next[res.value.key] = res.value.price;
                changed = true;
              }
            }
          }
          return changed ? next : prev;
        });
        for (const entry of updatedEntries) {
          evaluateAndSettlePaperOrdersSync({
            assetKey: entry.key,
            price: entry.price,
            updatedAtMs: pollNowMs,
            candleBars: entry.bars,
          });
        }
      } finally {
        pollInFlight = false;
      }
    };
    const onWake = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void poll();
      }
    };
    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 1500);
    if (typeof window !== 'undefined') {
      window.addEventListener('online', onWake);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onWake);
    }
    return () => {
      active = false;
      clearInterval(timer);
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onWake);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onWake);
      }
    };
  }, [offChartOpenAssets, evaluateAndSettlePaperOrdersSync]);

  // Backup auto-trigger evaluation on any React state update (order creation, target edit, candle hydration).
  // Rate-limited to ~1Hz: live ticks are already evaluated synchronously from the stream flush,
  // so this backup path no longer needs to re-run on every candle/paperLivePrices identity change.
  useEffect(() => {
    const nowMs = Date.now();
    if (nowMs - lastPaperEvalRunAtRef.current < 1000) return;
    lastPaperEvalRunAtRef.current = nowMs;
    evaluateAndSettlePaperOrdersSync();
  }, [paperOrders, paperLivePrices, candles, evaluateAndSettlePaperOrdersSync]);
}
