import { useCallback } from 'react';
import {
  applyAssetOrderTargets,
  closePaperOrder,
  createOrderEnvelopeTracker,
  createPaperOrders,
  getPaperAssetKey,
} from '../services/paperTradingEngine';
import {
  createLocalPaperOrdersBatch,
  saveLocalPaperAccountBalance,
  settleLocalPaperOrdersBatch,
  updateLocalPaperOrderTargetsBatch,
} from '../services/localWorkspaceDb';
import {
  validateClosePaperOrderAction,
  validateOpenPaperOrderInput,
  validatePaperBalanceUpdate,
  validateTargetsForOrdersDetailed,
} from '../validation/index';
import type { MarketType, } from '../types/market';
import type { PaperOrderSide } from '../types/paperTrading';
import type { useTerminalShellState } from './useTerminalShellState';
import type { usePaperTradingState } from './usePaperTradingState';
import type { useAccountWorkspaceState } from './useAccountWorkspaceState';

type ShellApi = ReturnType<typeof useTerminalShellState>;
type PaperApi = ReturnType<typeof usePaperTradingState>;
type AccountApi = ReturnType<typeof useAccountWorkspaceState>;

export interface PaperTradingActionsDeps {
  shell: ShellApi;
  paper: PaperApi;
  account: AccountApi;
  /** Computed in App from the matched candles/ticker keys (original derived block). */
  currentPrice: number;
}

export interface PaperTradingActionsApi {
  handleUpdatePaperBalance: (
    newBalance: number,
    resetInitial?: boolean,
    explicitInitialBalance?: number,
    auditAction?: string,
    auditDetails?: string
  ) => void;
  handleOpenPaperOrder: (params: {
    symbol: string;
    market: MarketType;
    side: PaperOrderSide;
    lots: number;
    count?: number;
    leverage: number;
    entryPrice: number;
    takeProfit?: number | null;
    stopLoss?: number | null;
    sourceId?: string;
    finNative?: string;
  }) => boolean;
  handleClosePaperOrder: (orderId: string, exitPrice: number) => void;
  handleCloseAllPaperOrders: () => void;
  handleUpdatePaperOrderTargets: (
    orderId: string,
    takeProfit: number | null,
    stopLoss: number | null
  ) => void;
  handleUpdateAssetPaperOrderTargets: (
    targetSymbol: string,
    targetMarket: MarketType,
    takeProfit: number | null | undefined,
    stopLoss: number | null | undefined,
    sideFilter?: PaperOrderSide | 'ALL',
    sourceId?: string
  ) => void;
}

export function usePaperTradingActions(deps: PaperTradingActionsDeps): PaperTradingActionsApi {
  const { shell, paper, account } = deps;
  const { symbol, market, finInstrument } = shell;
  const {
    setPaperBalance,
    setPaperInitialBalance,
    setPaperOrders,
    commitPaperMemoryAndLocal,
    latestPaperRef,
    latestCandlesMetaRef,
    latestPaperLivePricesRef,
    postEntryEnvelopesRef,
    settlingPaperIdsRef,
    recentlySettledOrdersRef,
    guestMutatedBeforeIdbRef,
    persistPaperLocal,
    enqueueBatchedPaperWrite,
  } = paper;
  const { user, setSyncStatus, setSyncError, setLocalNotice } = account;
  const { currentPrice } = deps;
  const handleUpdatePaperBalance = useCallback(
    (
      newBalance: number,
      resetInitial = false,
      explicitInitialBalance?: number,
      auditAction?: string,
      auditDetails?: string
    ) => {
      const snap = latestPaperRef.current;
      const lockedMargin = snap.orders
        .filter((o) => o.status === 'open')
        .reduce((sum, o) => sum + o.marginUsd, 0);
      const balRes = validatePaperBalanceUpdate({
        balance: Number(Number(newBalance).toFixed(2)),
        initialBalance:
          explicitInitialBalance !== undefined
            ? Number(Number(explicitInitialBalance).toFixed(2))
            : undefined,
        lockedMargin,
        resetInitial,
      });
      if (!balRes.ok) return;

      const cleanBalance = Number(balRes.value.balance.toFixed(2));
      const nextInitial =
        balRes.value.initialBalance !== undefined
          ? Number(balRes.value.initialBalance.toFixed(2))
          : resetInitial
          ? cleanBalance
          : snap.initialBalance;
      const shouldSyncInitial =
        resetInitial || balRes.value.initialBalance !== undefined;

      guestMutatedBeforeIdbRef.current = true;
      latestPaperRef.current = {
        ...snap,
        balance: cleanBalance,
        initialBalance: nextInitial,
      };
      setPaperBalance(cleanBalance);
      if (shouldSyncInitial) {
        setPaperInitialBalance(nextInitial);
      }

      commitPaperMemoryAndLocal(
        cleanBalance,
        nextInitial,
        latestPaperRef.current.orders,
        user?.isLocalAccount ? user.uid : undefined
      );

      if (user && user.isLocalAccount) {
        persistPaperLocal(user, {
          balance: cleanBalance,
          initialBalance: nextInitial,
          auditAction: auditAction || (resetInitial ? 'RESET_BALANCE' : 'UPDATE_BALANCE'),
          auditDetails: auditDetails || `Balance: ${cleanBalance}`,
        });

        if (true) {
          const uid = user.uid;
          void enqueueBatchedPaperWrite(() =>
            saveLocalPaperAccountBalance(
              uid,
              cleanBalance,
              shouldSyncInitial ? nextInitial : undefined
            )
          ).catch(() => {
            setSyncStatus('local');
            setSyncError(null);
            setLocalNotice('Perubahan akun belum selesai tersimpan pada database perangkat.');
          });
        }
      }
    },
    [user, enqueueBatchedPaperWrite, commitPaperMemoryAndLocal, persistPaperLocal]
  );

  const handleOpenPaperOrder = useCallback(
    (params: {
      symbol: string;
      market: MarketType;
      side: PaperOrderSide;
      lots: number;
      count?: number;
      leverage: number;
      entryPrice: number;
      takeProfit?: number | null;
      stopLoss?: number | null;
      sourceId?: string;
      finNative?: string;
    }): boolean => {
      const snap = latestPaperRef.current;
      const lockedMargin = snap.orders
        .filter((o) => o.status === 'open')
        .reduce((sum, o) => sum + o.marginUsd, 0);
      const availableBalance = Math.max(0, snap.balance - lockedMargin);

      const orderRes = validateOpenPaperOrderInput({
        symbol: params.symbol,
        market: params.market,
        side: params.side,
        lots: params.lots,
        positionCount: params.count ?? 1,
        leverage: params.leverage,
        entryPrice: params.entryPrice,
        takeProfit: params.takeProfit,
        stopLoss: params.stopLoss,
        availableBalance,
      });
      if (!orderRes.ok) return false;

      const valid = orderRes.value;
      const effectiveSourceId =
        params.sourceId && params.sourceId !== 'binance' ? params.sourceId : undefined;
      const effectiveFinNative = effectiveSourceId ? params.finNative : undefined;
      const ordersToCreate = createPaperOrders({
        symbol: valid.symbol,
        market: valid.market,
        side: valid.side,
        lotsPerOrder: valid.lots,
        positionCount: valid.positionCount,
        leverage: valid.leverage,
        entryPrice: valid.entryPrice,
        takeProfit: valid.takeProfit,
        stopLoss: valid.stopLoss,
        sourceId: effectiveSourceId,
        finNative: effectiveFinNative,
      });

      const totalMargin = ordersToCreate.reduce((sum, o) => sum + o.marginUsd, 0);
      if (totalMargin > availableBalance + 1e-6) {
        return false;
      }

      const orderAssetKey = getPaperAssetKey(valid.symbol, valid.market, effectiveSourceId);
      const chartMeta = latestCandlesMetaRef.current;
      const activeBar =
        chartMeta.assetKey === orderAssetKey && chartMeta.candles.length > 0
          ? chartMeta.candles[chartMeta.candles.length - 1]
          : null;
      for (const created of ordersToCreate) {
        postEntryEnvelopesRef.current.set(
          created.orderId,
          createOrderEnvelopeTracker(
            created.orderId,
            valid.entryPrice,
            created.openedAtMs,
            activeBar
          )
        );
      }

      const nextOrders = [...ordersToCreate, ...snap.orders];
      latestPaperRef.current = {
        ...snap,
        orders: nextOrders,
      };
      guestMutatedBeforeIdbRef.current = true;
      setPaperOrders(nextOrders);

      commitPaperMemoryAndLocal(
        snap.balance,
        snap.initialBalance,
        nextOrders,
        user?.isLocalAccount ? user.uid : undefined
      );

      if (user && user.isLocalAccount) {
        persistPaperLocal(user, {
          balance: snap.balance,
          initialBalance: snap.initialBalance,
          orders: ordersToCreate,
          auditAction: ordersToCreate.length === 1 ? 'OPEN_ORDER' : 'OPEN_BATCH_ORDERS',
          auditDetails: `${ordersToCreate.length} x ${valid.symbol} ${valid.side}`,
        });
        if (true) {
          void enqueueBatchedPaperWrite(() => createLocalPaperOrdersBatch(user.uid, ordersToCreate)).catch(() => {
            setSyncStatus('local');
            setSyncError(null);
            setLocalNotice('Posisi belum selesai ditulis ke database lokal.');
          });
        }
      }
      return true;
    },
    [user, enqueueBatchedPaperWrite, commitPaperMemoryAndLocal, persistPaperLocal]
  );

  const handleClosePaperOrder = useCallback(
    (orderId: string, exitPrice: number) => {
      const snap = latestPaperRef.current;
      const target = snap.orders.find(
        (o) => o.orderId === orderId && o.status === 'open'
      );
      if (!target) {
        return;
      }

      const activeAssetKey = getPaperAssetKey(symbol, market, finInstrument?.sourceId);
      const targetAssetKey = getPaperAssetKey(target.symbol, target.market, target.sourceId);
      const liveMark = latestPaperLivePricesRef.current[targetAssetKey];
      const safeExit =
        Number.isFinite(liveMark) && liveMark > 0
          ? liveMark
          : targetAssetKey === activeAssetKey && Number.isFinite(currentPrice) && currentPrice > 0
          ? currentPrice
          : Number.isFinite(exitPrice) && exitPrice > 0
          ? exitPrice
          : target.entryPrice;

      const closeRes = validateClosePaperOrderAction({
        orders: snap.orders,
        orderId,
        exitPrice: safeExit,
        closeReason: 'MANUAL',
      });
      if (!closeRes.ok) return;

      settlingPaperIdsRef.current.delete(orderId);
      recentlySettledOrdersRef.current.delete(orderId);

      const closed = closePaperOrder(
        closeRes.value.order,
        closeRes.value.exitPrice,
        closeRes.value.closeReason,
        Date.now()
      );
      recentlySettledOrdersRef.current.set(orderId, closed);
      const nextBalance = Math.max(
        0,
        Number((snap.balance + closed.realizedPnlUsd).toFixed(2))
      );
      const nextOrders = snap.orders.map((o) => (o.orderId === orderId ? closed : o));
      latestPaperRef.current = {
        ...snap,
        balance: nextBalance,
        orders: nextOrders,
      };
      guestMutatedBeforeIdbRef.current = true;

      setPaperBalance(nextBalance);
      setPaperOrders(nextOrders);

      commitPaperMemoryAndLocal(
        nextBalance,
        snap.initialBalance,
        nextOrders,
        user?.isLocalAccount ? user.uid : undefined
      );

      if (user && user.isLocalAccount) {
        const uid = user.uid;
        const initBal = snap.initialBalance;
        persistPaperLocal(user, {
          balance: nextBalance,
          initialBalance: initBal,
          orders: [closed],
          auditAction: 'CLOSE_ORDER',
          auditDetails: `${closed.symbol} PnL: ${closed.realizedPnlUsd.toFixed(2)}`,
        });

        if (true) {
          void enqueueBatchedPaperWrite(() =>
            settleLocalPaperOrdersBatch(uid, [closed], nextBalance, initBal)
          ).catch(() => {
            setSyncStatus('local');
            setSyncError(null);
            setLocalNotice('Penutupan posisi belum selesai ditulis ke database lokal.');
          });
        }
      }
    },
    [symbol, market, finInstrument?.sourceId, currentPrice, user, enqueueBatchedPaperWrite, commitPaperMemoryAndLocal, persistPaperLocal]
  );

  const handleCloseAllPaperOrders = useCallback(() => {
    const snap = latestPaperRef.current;
    const openToClose = snap.orders.filter((o) => o.status === 'open');
    if (openToClose.length === 0) return;

    const nowMs = Date.now();
    const liveMap = latestPaperLivePricesRef.current;
    const activeAssetKey = getPaperAssetKey(symbol, market, finInstrument?.sourceId);
    const closedList = openToClose.map((o) => {
      settlingPaperIdsRef.current.delete(o.orderId);
      recentlySettledOrdersRef.current.delete(o.orderId);
      const key = getPaperAssetKey(o.symbol, o.market, o.sourceId);
      const mark =
        liveMap[key] ??
        (key === activeAssetKey && currentPrice > 0
          ? currentPrice
          : o.entryPrice);
      const closed = closePaperOrder(o, mark, 'MANUAL', nowMs);
      recentlySettledOrdersRef.current.set(o.orderId, closed);
      return closed;
    });

    const closedMap = new Map(closedList.map((c) => [c.orderId, c]));
    const totalDelta = closedList.reduce((sum, c) => sum + c.realizedPnlUsd, 0);
    const nextBalance = Math.max(
      0,
      Number((snap.balance + totalDelta).toFixed(2))
    );
    const nextOrders = snap.orders.map((o) => closedMap.get(o.orderId) ?? o);
    latestPaperRef.current = {
      ...snap,
      balance: nextBalance,
      orders: nextOrders,
    };
    guestMutatedBeforeIdbRef.current = true;

    setPaperBalance(nextBalance);
    setPaperOrders(nextOrders);

    commitPaperMemoryAndLocal(
      nextBalance,
      snap.initialBalance,
      nextOrders,
      user?.isLocalAccount ? user.uid : undefined
    );

    if (user && user.isLocalAccount) {
      const uid = user.uid;
      const initBal = snap.initialBalance;
      persistPaperLocal(user, {
        balance: nextBalance,
        initialBalance: initBal,
        orders: closedList,
        auditAction: 'CLOSE_ALL_ORDERS',
        auditDetails: `Closed ${closedList.length} orders, Total PnL: ${totalDelta.toFixed(2)}`,
      });

      if (true) {
        void enqueueBatchedPaperWrite(() =>
          settleLocalPaperOrdersBatch(uid, closedList, nextBalance, initBal)
        ).catch(() => {
          setSyncStatus('local');
          setSyncError(null);
          setLocalNotice('Penutupan posisi belum selesai ditulis ke database lokal.');
        });
      }
    }
  }, [
    symbol,
    market,
    finInstrument?.sourceId,
    currentPrice,
    user,
    enqueueBatchedPaperWrite,
    commitPaperMemoryAndLocal,
    persistPaperLocal,
  ]);

  const handleUpdatePaperOrderTargets = useCallback(
    (orderId: string, takeProfit: number | null, stopLoss: number | null) => {
      const snap = latestPaperRef.current;
      const target = snap.orders.find((o) => o.orderId === orderId && o.status === 'open');
      if (!target) return;

      const activeAssetKey = getPaperAssetKey(symbol, market, finInstrument?.sourceId);
      const assetKey = getPaperAssetKey(target.symbol, target.market, target.sourceId);
      const liveMark =
        assetKey === activeAssetKey && currentPrice > 0
          ? currentPrice
          : latestPaperLivePricesRef.current[assetKey] ?? target.entryPrice;
      const refPrice = Number.isFinite(liveMark) && liveMark > 0 ? liveMark : target.entryPrice;

      const validRes = validateTargetsForOrdersDetailed(
        [target],
        refPrice,
        takeProfit,
        stopLoss
      );
      if (!validRes.ok) return;

      const editNowMs = Date.now();
      const chartMeta = latestCandlesMetaRef.current;
      const activeBar =
        chartMeta.assetKey === assetKey && chartMeta.candles.length > 0
          ? chartMeta.candles[chartMeta.candles.length - 1]
          : null;
      postEntryEnvelopesRef.current.set(
        orderId,
        createOrderEnvelopeTracker(orderId, refPrice, editNowMs, activeBar)
      );

      const nextOrders = snap.orders.map((o) =>
        o.orderId === orderId && o.status === 'open'
          ? {
              ...o,
              takeProfit: validRes.value.takeProfit ?? null,
              stopLoss: validRes.value.stopLoss ?? null,
            }
          : o
      );
      latestPaperRef.current = { ...snap, orders: nextOrders };
      guestMutatedBeforeIdbRef.current = true;
      setPaperOrders(nextOrders);

      commitPaperMemoryAndLocal(
        snap.balance,
        snap.initialBalance,
        nextOrders,
        user?.isLocalAccount ? user.uid : undefined
      );

      if (user && user.isLocalAccount) {
        const updatedOrder = nextOrders.find((o) => o.orderId === orderId);
        if (updatedOrder) {
          persistPaperLocal(user, { orders: [updatedOrder] });
          if (true) {
            void enqueueBatchedPaperWrite(() => updateLocalPaperOrderTargetsBatch(user.uid, [{
              orderId: updatedOrder.orderId,
              takeProfit: updatedOrder.takeProfit,
              stopLoss: updatedOrder.stopLoss,
            }])).catch(() => {
              setSyncStatus('local');
              setSyncError(null);
              setLocalNotice('Target posisi belum selesai ditulis ke database lokal.');
            });
          }
        }
      }
    },
    [symbol, market, finInstrument?.sourceId, currentPrice, user, enqueueBatchedPaperWrite, commitPaperMemoryAndLocal, persistPaperLocal]
  );

  const handleUpdateAssetPaperOrderTargets = useCallback(
    (
      targetSymbol: string,
      targetMarket: MarketType,
      takeProfit: number | null | undefined,
      stopLoss: number | null | undefined,
      sideFilter: PaperOrderSide | 'ALL' = 'ALL',
      sourceId?: string
    ) => {
      const excluded = new Set<string>([
        ...settlingPaperIdsRef.current,
        ...recentlySettledOrdersRef.current.keys(),
      ]);
      const snap = latestPaperRef.current;
      const normSym = targetSymbol.trim().toUpperCase();
      const targetKey = getPaperAssetKey(normSym, targetMarket, sourceId);
      const activeAssetKey = getPaperAssetKey(symbol, market, finInstrument?.sourceId);
      const targetOrders = snap.orders.filter(
        (o) =>
          o.status === 'open' &&
          !excluded.has(o.orderId) &&
          getPaperAssetKey(o.symbol, o.market, o.sourceId) === targetKey &&
          (sideFilter === 'ALL' || o.side === sideFilter)
      );
      if (targetOrders.length === 0) return;

      const assetKey = targetKey;
      const liveMark =
        assetKey === activeAssetKey && currentPrice > 0
          ? currentPrice
          : latestPaperLivePricesRef.current[assetKey] ?? targetOrders[0].entryPrice;
      const refPrice =
        Number.isFinite(liveMark) && liveMark > 0 ? liveMark : targetOrders[0].entryPrice;

      const validRes = validateTargetsForOrdersDetailed(
        targetOrders,
        refPrice,
        takeProfit,
        stopLoss,
        { requireAtLeastOneTargetParam: true }
      );
      if (!validRes.ok) return;

      const { nextOrders, updatedTargets } = applyAssetOrderTargets(snap.orders, {
        symbol: normSym,
        market: targetMarket,
        sourceId,
        takeProfit: validRes.value.takeProfit,
        stopLoss: validRes.value.stopLoss,
        sideFilter,
        excludeOrderIds: excluded,
      });
      if (updatedTargets.length === 0) return;

      const editNowMs = Date.now();
      const chartMeta = latestCandlesMetaRef.current;
      const activeBar =
        chartMeta.assetKey === assetKey && chartMeta.candles.length > 0
          ? chartMeta.candles[chartMeta.candles.length - 1]
          : null;
      for (const u of updatedTargets) {
        postEntryEnvelopesRef.current.set(
          u.orderId,
          createOrderEnvelopeTracker(u.orderId, refPrice, editNowMs, activeBar)
        );
      }

      latestPaperRef.current = { ...snap, orders: nextOrders };
      guestMutatedBeforeIdbRef.current = true;
      setPaperOrders(nextOrders);

      commitPaperMemoryAndLocal(
        snap.balance,
        snap.initialBalance,
        nextOrders,
        user?.isLocalAccount ? user.uid : undefined
      );

      if (user && user.isLocalAccount) {
        const updatedIds = new Set(updatedTargets.map((u) => u.orderId));
        const changedOrders = nextOrders.filter((o) => updatedIds.has(o.orderId));
        if (changedOrders.length > 0) {
          persistPaperLocal(user, { orders: changedOrders });
          if (true) {
            void enqueueBatchedPaperWrite(() => updateLocalPaperOrderTargetsBatch(user.uid, changedOrders.map((order) => ({
              orderId: order.orderId,
              takeProfit: order.takeProfit,
              stopLoss: order.stopLoss,
            })))).catch(() => {
              setSyncStatus('local');
              setSyncError(null);
              setLocalNotice('Target posisi belum selesai ditulis ke database lokal.');
            });
          }
        }
      }
    },
    [symbol, market, finInstrument?.sourceId, currentPrice, user, enqueueBatchedPaperWrite, commitPaperMemoryAndLocal, persistPaperLocal]
  );
  return {
    handleUpdatePaperBalance,
    handleOpenPaperOrder,
    handleClosePaperOrder,
    handleCloseAllPaperOrders,
    handleUpdatePaperOrderTargets,
    handleUpdateAssetPaperOrderTargets,
  };
}
