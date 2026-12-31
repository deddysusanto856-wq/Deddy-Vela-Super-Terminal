import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveFinancialProxyRequest } from './server/financial-proxy-core.mjs';
import {
  hasUnsafeKeys,
  stripUnsafeKeys,
  validatePaperOrderRecord,
  validateStreamParams,
} from './src/validation/index.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535');
}

const SPOT_UPSTREAMS = [
  'https://data-api.binance.vision',
  'https://api.binance.com',
  'https://api-gcp.binance.com',
  'https://api1.binance.com',
  'https://api2.binance.com',
  'https://api3.binance.com',
  'https://api4.binance.com',
];

const FUTURES_UPSTREAMS = [
  // Official USD-M Futures REST base endpoint documented by Binance.
  'https://fapi.binance.com',
];

const SPOT_WS_UPSTREAMS = [
  'wss://data-stream.binance.vision/stream',
  'wss://stream.binance.com:9443/stream',
  'wss://stream.binance.com:443/stream',
];

const FUTURES_WS_UPSTREAMS = [
  'wss://fstream.binance.com/stream',
  'wss://fstream.binance.com/ws',
];

const WS_MAX_SESSION_MS = 23 * 60 * 60 * 1000;

const proxyCache = new Map<string, { body: string; expiresAt: number }>();
const inFlightProxyRequests = new Map<
  string,
  Promise<{ status: number; body: string; contentType: string; retryAfter?: string }>
>();
const upstreamCooldowns = new Map<string, number>();
const MAX_PROXY_CACHE_ENTRIES = 1024;
const PROXY_RATE_LIMIT_PER_MINUTE = 1200;
const MAX_CONCURRENT_PROXY_REQUESTS = 64;
let activeProxyRequests = 0;
let preferredSpotUpstreamIdx = 0;
let preferredFuturesUpstreamIdx = 0;
const proxyRequestWindows = new Map<string, { startedAt: number; count: number; lastSeenAt: number }>();

const ALLOWED_ENDPOINTS = {
  spot: new Set([
    '/api/v3/time',
    '/api/v3/ping',
    '/api/v3/exchangeInfo',
    '/api/v3/ticker/24hr',
    '/api/v3/ticker/price',
    '/api/v3/ticker/bookTicker',
    '/api/v3/ticker',
    '/api/v3/avgPrice',
    '/api/v3/klines',
    '/api/v3/uiKlines',
    '/api/v3/depth',
    '/api/v3/trades',
    '/api/v3/aggTrades',
  ]),
  futures: new Set([
    '/fapi/v1/time',
    '/fapi/v1/exchangeInfo',
    '/fapi/v1/ticker/24hr',
    '/fapi/v1/ticker/price',
    '/fapi/v1/ticker/bookTicker',
    '/fapi/v1/klines',
    '/fapi/v1/continuousKlines',
    '/fapi/v1/indexPriceKlines',
    '/fapi/v1/markPriceKlines',
    '/fapi/v1/premiumIndex',
    '/fapi/v1/fundingRate',
    '/fapi/v1/openInterest',
    '/fapi/v1/depth',
    '/fapi/v1/trades',
    '/fapi/v1/aggTrades',
  ]),
} as const;

const ALLOWED_QUERY_KEYS = new Set(['symbol', 'interval', 'limit', 'endTime', 'symbolStatus', 'showPermissionSets']);
const ALLOWED_INTERVALS = new Set(['1s', '1m', '3m', '5m', '15m', '30m', '1h', '2h', '4h', '6h', '8h', '12h', '1d', '3d', '1w', '1M']);

function getClientKey(req: express.Request): string {
  // Express only trusts X-Forwarded-For when an explicit proxy-hop policy is set.
  // Never parse the header directly: clients can spoof it to rotate rate-limit keys.
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function rateLimitProxyRequest(req: express.Request, res: express.Response, next: express.NextFunction): void {
  const now = Date.now();
  const key = getClientKey(req);
  let window = proxyRequestWindows.get(key);
  if (!window || now - window.startedAt >= 60_000) {
    window = { startedAt: now, count: 0, lastSeenAt: now };
    proxyRequestWindows.set(key, window);
  }
  window.count += 1;
  window.lastSeenAt = now;
  // Refresh insertion order so the first entry is the least recently used client.
  proxyRequestWindows.delete(key);
  proxyRequestWindows.set(key, window);
  for (const [clientKey, clientWindow] of proxyRequestWindows) {
    if (now - clientWindow.lastSeenAt > 120_000) proxyRequestWindows.delete(clientKey);
  }
  while (proxyRequestWindows.size > 5_000) {
    const oldestKey = proxyRequestWindows.keys().next().value;
    if (!oldestKey) break;
    proxyRequestWindows.delete(oldestKey);
  }
  if (window.count > PROXY_RATE_LIMIT_PER_MINUTE) {
    res.setHeader('Retry-After', '5');
    res.status(429).json({ error: 'Proxy request limit exceeded. Retry shortly.' });
    return;
  }
  next();
}

function limitProxyConcurrency(_req: express.Request, res: express.Response, next: express.NextFunction): void {
  if (activeProxyRequests >= MAX_CONCURRENT_PROXY_REQUESTS) {
    res.setHeader('Retry-After', '1');
    res.status(503).json({ error: 'Market feed proxy is busy. Retry shortly.' });
    return;
  }
  activeProxyRequests += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    activeProxyRequests = Math.max(0, activeProxyRequests - 1);
  };
  res.once('finish', release);
  res.once('close', release);
  next();
}

function validateProxyQuery(rawQuery: string, market: 'spot' | 'futures'): boolean {
  if (rawQuery.length > 2048) return false;
  const params = new URLSearchParams(rawQuery.startsWith('?') ? rawQuery.slice(1) : rawQuery);
  const seen = new Set<string>();
  for (const [key, value] of params.entries()) {
    if (!ALLOWED_QUERY_KEYS.has(key) || seen.has(key)) return false;
    seen.add(key);
    if (key === 'symbolStatus' && (market !== 'spot' || value !== 'TRADING')) return false;
    if (key === 'showPermissionSets' && (market !== 'spot' || !['true', 'false'].includes(value))) return false;
    if (key === 'symbol' && !/^[A-Z0-9]{3,24}$/.test(value)) return false;
    if (key === 'interval') {
      if (!ALLOWED_INTERVALS.has(value)) return false;
      if (market === 'futures' && value === '1s') return false;
    }
    if (key === 'limit' && (!/^\d{1,4}$/.test(value) || Number(value) < 1 || Number(value) > 1000)) return false;
    if (key === 'endTime') {
      const endVal = Number(value);
      if (!/^\d{1,16}$/.test(value) || !Number.isSafeInteger(endVal) || endVal <= 0) return false;
    }
  }
  return true;
}

const staleCatalogCache = new Map<string, string>();

function isCatalogCacheablePath(binancePath: string): boolean {
  return (
    binancePath.includes('exchangeInfo') ||
    (binancePath.includes('ticker/24hr') && !binancePath.includes('symbol='))
  );
}

function cacheProxyResponse(cacheKey: string, body: string, ttl: number): void {
  const now = Date.now();
  for (const [key, value] of proxyCache) {
    if (value.expiresAt <= now) proxyCache.delete(key);
  }
  if (proxyCache.has(cacheKey)) {
    proxyCache.delete(cacheKey);
  } else if (proxyCache.size >= MAX_PROXY_CACHE_ENTRIES) {
    const oldestKey = proxyCache.keys().next().value;
    if (oldestKey) proxyCache.delete(oldestKey);
  }
  proxyCache.set(cacheKey, { body, expiresAt: now + ttl });
  if (isCatalogCacheablePath(cacheKey)) {
    staleCatalogCache.set(cacheKey, body);
  }
}

function getProxyCacheTtlMs(binancePath: string): number {
  if (binancePath.includes('/time')) return 0; // Never cache server clock sync responses
  if (binancePath.includes('exchangeInfo')) return 600_000; // 10 min
  if (binancePath.includes('ticker/24hr')) {
    return binancePath.includes('symbol=') ? 200 : 2_000;
  }
  const endTimeMatch = binancePath.match(/[?&]endTime=(\d+)/);
  if (endTimeMatch) {
    const endTimeMs = Number(endTimeMatch[1]);
    if (Number.isFinite(endTimeMs) && endTimeMs < Date.now() - 120_000) {
      return 300_000; // Immutable historical klines: 5 min
    }
  } else if (binancePath.includes('klines') || binancePath.includes('aggTrades')) {
    const limitMatch = binancePath.match(/[?&]limit=(\d+)/);
    const limitVal = limitMatch ? Number(limitMatch[1]) : 500;
    if (limitVal <= 5) return 0; // Never delay live tail fallback polls
    return 500;
  }
  return 0;
}

function parseRetryAfterMs(headerVal: string | null, status: number): number {
  if (headerVal) {
    const sec = Number(headerVal);
    if (Number.isFinite(sec) && sec > 0) return Math.min(180_000, sec * 1000);
  }
  if (status === 451) return 300_000;
  if (status === 418) return 90_000;
  return 15_000;
}

type UpstreamFetchResult = { status: number; body: string; contentType: string; retryAfter?: string };

async function trySingleUpstream(
  base: string,
  pathWithQuery: string,
  timeoutMs = 3500,
  externalSignal?: AbortSignal
): Promise<{ ok: true; res: UpstreamFetchResult } | { ok: false; fatal?: UpstreamFetchResult; stopAll?: UpstreamFetchResult }> {
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      return { ok: false };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upstreamRes = await fetch(`${base}${pathWithQuery}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const text = await upstreamRes.text();
    const contentType = upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8';
    if (upstreamRes.ok) {
      upstreamCooldowns.delete(base);
      return {
        ok: true,
        res: { status: upstreamRes.status, body: text, contentType },
      };
    }
    if (upstreamRes.status === 418 || upstreamRes.status === 429 || upstreamRes.status === 451) {
      const retryHeader = upstreamRes.headers.get('retry-after');
      const coolMs = parseRetryAfterMs(retryHeader, upstreamRes.status);
      upstreamCooldowns.set(base, Date.now() + coolMs);
      // Do NOT stopAll! Allow rotating to other healthy Binance mirrors!
      return {
        ok: false,
        fatal: {
          status: upstreamRes.status,
          body: text,
          contentType,
          retryAfter: retryHeader || String(Math.ceil(coolMs / 1000)),
        },
      };
    }
    if (upstreamRes.status === 400 || upstreamRes.status === 404) {
      return {
        ok: false,
        stopAll: { status: upstreamRes.status, body: text, contentType },
      };
    }
    upstreamCooldowns.set(base, Date.now() + 5_000);
    return {
      ok: false,
      fatal: { status: upstreamRes.status, body: text, contentType },
    };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function fetchBinanceUpstream(
  market: 'spot' | 'futures',
  pathWithQuery: string
): Promise<UpstreamFetchResult> {
  const allBases = market === 'futures' ? FUTURES_UPSTREAMS : SPOT_UPSTREAMS;
  const cacheKey = `${market}:${pathWithQuery}`;
  const ttl = getProxyCacheTtlMs(pathWithQuery);
  if (ttl > 0) {
    const cached = proxyCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      proxyCache.delete(cacheKey);
      proxyCache.set(cacheKey, cached);
      return { status: 200, body: cached.body, contentType: 'application/json; charset=utf-8' };
    }
  }

  const existingFlight = inFlightProxyRequests.get(cacheKey);
  if (existingFlight) {
    return existingFlight;
  }

  const job = (async (): Promise<UpstreamFetchResult> => {
    const startIdx = market === 'futures' ? preferredFuturesUpstreamIdx : preferredSpotUpstreamIdx;
    const now = Date.now();
    const healthyOrder: number[] = [];
    const cooledOrder: number[] = [];
    for (let offset = 0; offset < allBases.length; offset++) {
      const idx = (startIdx + offset) % allBases.length;
      const coolUntil = upstreamCooldowns.get(allBases[idx]) ?? 0;
      if (now >= coolUntil) healthyOrder.push(idx);
      else cooledOrder.push(idx);
    }
    const candidateIndices = healthyOrder.length > 0 ? [...healthyOrder, ...cooledOrder] : cooledOrder;

    let lastFatal: UpstreamFetchResult = {
      status: 502,
      body: JSON.stringify({ error: 'Market upstream unavailable' }),
      contentType: 'application/json; charset=utf-8',
    };

    // Hedged fast-path: try best mirror first, and hedge with 2nd mirror if > 850ms
    if (candidateIndices.length >= 2) {
      const idx0 = candidateIndices[0];
      const idx1 = candidateIndices[1];
      const ctrl0 = new AbortController();
      const ctrl1 = new AbortController();
      const p0 = trySingleUpstream(allBases[idx0], pathWithQuery, 3500, ctrl0.signal).then((r) => ({
        idx: idx0,
        r,
      }));
      let hedgeStarted = false;
      let p1: Promise<{ idx: number; r: Awaited<ReturnType<typeof trySingleUpstream>> }> | null = null;
      let hedgeTimerId: ReturnType<typeof setTimeout> | null = null;
      const hedgeTrigger = new Promise<'hedge'>((resolve) => {
        hedgeTimerId = setTimeout(() => resolve('hedge'), 850);
      });

      const firstOutcome = await Promise.race([p0, hedgeTrigger]);
      if (hedgeTimerId) {
        clearTimeout(hedgeTimerId);
        hedgeTimerId = null;
      }

      if (firstOutcome !== 'hedge') {
        if (firstOutcome.r.ok) {
          if (market === 'futures') preferredFuturesUpstreamIdx = firstOutcome.idx;
          else preferredSpotUpstreamIdx = firstOutcome.idx;
          if (ttl > 0) cacheProxyResponse(cacheKey, firstOutcome.r.res.body, ttl);
          return firstOutcome.r.res;
        }
        if (firstOutcome.r.stopAll) return firstOutcome.r.stopAll;
        if (firstOutcome.r.fatal) lastFatal = firstOutcome.r.fatal;
      } else {
        hedgeStarted = true;
        p1 = trySingleUpstream(allBases[idx1], pathWithQuery, 3500, ctrl1.signal).then((r) => ({
          idx: idx1,
          r,
        }));
        const raceTwo = await Promise.race([p0, p1]);
        if (raceTwo.r.ok) {
          if (raceTwo.idx === idx0) ctrl1.abort();
          else ctrl0.abort();
          if (market === 'futures') preferredFuturesUpstreamIdx = raceTwo.idx;
          else preferredSpotUpstreamIdx = raceTwo.idx;
          if (ttl > 0) cacheProxyResponse(cacheKey, raceTwo.r.res.body, ttl);
          return raceTwo.r.res;
        }
        if (raceTwo.r.stopAll) {
          if (raceTwo.idx === idx0) ctrl1.abort();
          else ctrl0.abort();
          return raceTwo.r.stopAll;
        }
        if (raceTwo.r.fatal) lastFatal = raceTwo.r.fatal;
        const otherPromise = raceTwo.idx === idx0 ? p1 : p0;
        const otherOutcome = await otherPromise;
        if (otherOutcome.r.ok) {
          if (market === 'futures') preferredFuturesUpstreamIdx = otherOutcome.idx;
          else preferredSpotUpstreamIdx = otherOutcome.idx;
          if (ttl > 0) cacheProxyResponse(cacheKey, otherOutcome.r.res.body, ttl);
          return otherOutcome.r.res;
        }
        if (otherOutcome.r.stopAll) return otherOutcome.r.stopAll;
        if (otherOutcome.r.fatal) lastFatal = otherOutcome.r.fatal;
      }

      const startOffset = hedgeStarted ? 2 : 1;
      for (let i = startOffset; i < candidateIndices.length; i++) {
        const idx = candidateIndices[i];
        const attempt = await trySingleUpstream(allBases[idx], pathWithQuery, 3500);
        if (attempt.ok) {
          if (market === 'futures') preferredFuturesUpstreamIdx = idx;
          else preferredSpotUpstreamIdx = idx;
          if (ttl > 0) cacheProxyResponse(cacheKey, attempt.res.body, ttl);
          return attempt.res;
        }
        if (attempt.stopAll) return attempt.stopAll;
        if (attempt.fatal) lastFatal = attempt.fatal;
      }
      if (isCatalogCacheablePath(pathWithQuery)) {
        const staleBody = staleCatalogCache.get(cacheKey);
        if (staleBody) {
          return {
            status: 200,
            body: staleBody,
            contentType: 'application/json; charset=utf-8',
          };
        }
      }
      return lastFatal;
    }

    const idxOnly = candidateIndices[0] ?? 0;
    const single = await trySingleUpstream(allBases[idxOnly], pathWithQuery, 3500);
    if (single.ok) {
      if (ttl > 0) cacheProxyResponse(cacheKey, single.res.body, ttl);
      return single.res;
    }
    if (isCatalogCacheablePath(pathWithQuery)) {
      const staleBody = staleCatalogCache.get(cacheKey);
      if (staleBody) {
        return {
          status: 200,
          body: staleBody,
          contentType: 'application/json; charset=utf-8',
        };
      }
    }
    return single.stopAll ?? single.fatal ?? lastFatal;
  })().finally(() => {
    inFlightProxyRequests.delete(cacheKey);
  });
  inFlightProxyRequests.set(cacheKey, job);
  return job;
}

// Shared Binance WebSocket -> SSE real-time bridge so browser clients keep live stream even if client WS is blocked
interface StreamHubRoom {
  key: string;
  symbol: string;
  market: 'spot' | 'futures';
  interval: string;
  clients: Set<express.Response>;
  ws: WebSocket | null;
  attempt: number;
  handshakeTimer: ReturnType<typeof setTimeout> | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  restPollTimer: ReturnType<typeof setInterval> | null;
  heartbeatTimer: ReturnType<typeof setInterval> | null;
  lastWsOpenAt: number;
  lastUpstreamMsgAt: number;
  closed: boolean;
}

const streamHubRooms = new Map<string, StreamHubRoom>();

function writeSseFrame(clients: Set<express.Response>, frame: string): void {
  for (const res of clients) {
    try {
      if (res.writableEnded || res.destroyed) {
        clients.delete(res);
        continue;
      }
      if (res.writableNeedDrain) continue;
      res.write(frame);
    } catch {
      clients.delete(res);
      try { res.destroy(); } catch { /* Ignore socket teardown errors. */ }
    }
  }
}

function broadcastSseEvent(room: StreamHubRoom, payloadJson: string): void {
  writeSseFrame(room.clients, `data: ${payloadJson}\n\n`);
}

function stopStreamRoom(room: StreamHubRoom): void {
  room.closed = true;
  if (room.handshakeTimer) {
    clearTimeout(room.handshakeTimer);
    room.handshakeTimer = null;
  }
  if (room.reconnectTimer) {
    clearTimeout(room.reconnectTimer);
    room.reconnectTimer = null;
  }
  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }
  if (room.restPollTimer) {
    clearInterval(room.restPollTimer);
    room.restPollTimer = null;
  }
  if (room.heartbeatTimer) {
    clearInterval(room.heartbeatTimer);
    room.heartbeatTimer = null;
  }
  if (room.ws) {
    room.ws.onopen = null;
    room.ws.onmessage = null;
    room.ws.onerror = null;
    room.ws.onclose = null;
    try {
      if (room.ws.readyState === WebSocket.OPEN || room.ws.readyState === WebSocket.CONNECTING) {
        room.ws.close();
      }
    } catch {
      // Ignore close error
    }
    room.ws = null;
  }
  streamHubRooms.delete(room.key);
}

function connectStreamRoomWs(room: StreamHubRoom): void {
  if (room.closed || typeof WebSocket !== 'function') return;
  if (room.handshakeTimer) {
    clearTimeout(room.handshakeTimer);
    room.handshakeTimer = null;
  }
  if (room.reconnectTimer) {
    clearTimeout(room.reconnectTimer);
    room.reconnectTimer = null;
  }
  if (room.ws) {
    room.ws.onopen = null;
    room.ws.onmessage = null;
    room.ws.onerror = null;
    room.ws.onclose = null;
    try {
      room.ws.close();
    } catch {
      // Ignore
    }
    room.ws = null;
  }

  const lower = room.symbol.toLowerCase();
  const klineStream = `${lower}@kline_${room.interval}`;
  const tickerStream = `${lower}@ticker`;
  const aggTradeStream = `${lower}@aggTrade`;
  const streams = `${klineStream}/${tickerStream}/${aggTradeStream}`;

  const bases = room.market === 'futures' ? FUTURES_WS_UPSTREAMS : SPOT_WS_UPSTREAMS;
  const base = bases[room.attempt % bases.length];
  const isRawWs = base.endsWith('/ws');
  const url = isRawWs ? `${base}/${klineStream}` : `${base}?streams=${streams}`;

  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    room.attempt += 1;
    room.reconnectTimer = setTimeout(() => connectStreamRoomWs(room), Math.min(3000, 300 * room.attempt));
    return;
  }

  room.ws = ws;
  room.handshakeTimer = setTimeout(() => {
    room.handshakeTimer = null;
    if (!room.closed && room.ws === ws && ws.readyState !== WebSocket.OPEN) {
      room.attempt += 1;
      connectStreamRoomWs(room);
    }
  }, 3000);

  ws.onopen = () => {
    if (room.handshakeTimer) {
      clearTimeout(room.handshakeTimer);
      room.handshakeTimer = null;
    }
    if (room.closed || room.ws !== ws) return;
    room.attempt = 0;
    room.lastWsOpenAt = Date.now();
    if (isRawWs) {
      const subParams = [klineStream, tickerStream, aggTradeStream];
      try {
        ws.send(JSON.stringify({ method: 'SUBSCRIBE', params: subParams, id: 1 }));
      } catch {
        // Ignore
      }
    }
  };

  ws.onmessage = (ev) => {
    if (room.closed || room.ws !== ws) return;
    room.lastUpstreamMsgAt = Date.now();
    if (typeof ev.data === 'string' && ev.data.length > 0) {
      broadcastSseEvent(room, ev.data);
    }
  };

  ws.onerror = () => {
    if (room.handshakeTimer) {
      clearTimeout(room.handshakeTimer);
      room.handshakeTimer = null;
    }
  };

  ws.onclose = () => {
    if (room.handshakeTimer) {
      clearTimeout(room.handshakeTimer);
      room.handshakeTimer = null;
    }
    if (room.closed || room.ws !== ws) return;
    room.ws = null;
    room.attempt += 1;
    const delay = Math.min(3000, 200 * Math.pow(1.4, Math.min(room.attempt, 6)));
    room.reconnectTimer = setTimeout(() => connectStreamRoomWs(room), Math.round(delay));
  };
}

function getOrCreateStreamRoom(symbol: string, market: 'spot' | 'futures', interval: string): StreamHubRoom {
  const key = `${market}:${symbol}:${interval}`;
  let room = streamHubRooms.get(key);
  if (room) {
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    return room;
  }

  room = {
    key,
    symbol,
    market,
    interval,
    clients: new Set(),
    ws: null,
    attempt: 0,
    handshakeTimer: null,
    reconnectTimer: null,
    cleanupTimer: null,
    restPollTimer: null,
    heartbeatTimer: null,
    lastWsOpenAt: 0,
    lastUpstreamMsgAt: 0,
    closed: false,
  };
  streamHubRooms.set(key, room);
  connectStreamRoomWs(room);

  // Server-side REST fallback + zombie WS watchdog if upstream WS goes quiet
  room.restPollTimer = setInterval(async () => {
    if (!room || room.closed || room.clients.size === 0) return;
    const now = Date.now();
    const lastActivityAt = Math.max(room.lastUpstreamMsgAt, 0);
    if (
      room.ws &&
      typeof WebSocket === 'function' &&
      room.ws.readyState === WebSocket.OPEN &&
      ((Math.max(lastActivityAt, room.lastWsOpenAt) > 0 &&
        now - Math.max(lastActivityAt, room.lastWsOpenAt) > 12_000) ||
        (room.lastWsOpenAt > 0 && now - room.lastWsOpenAt >= WS_MAX_SESSION_MS))
    ) {
      room.attempt += 1;
      connectStreamRoomWs(room);
    }
    if (now - lastActivityAt < 2200) return;
    const tickerPath =
      market === 'futures'
        ? `/fapi/v1/ticker/24hr?symbol=${encodeURIComponent(symbol)}`
        : `/api/v3/ticker/24hr?symbol=${encodeURIComponent(symbol)}`;
    const klinePath =
      market === 'futures'
        ? `/fapi/v1/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=2`
        : `/api/v3/uiKlines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=2`;

    try {
      const [tRes, kRes] = await Promise.all([
        fetchBinanceUpstream(market, tickerPath),
        fetchBinanceUpstream(market, klinePath),
      ]);
      if (room.closed) return;
      if (tRes.status === 200) {
        const tJson = JSON.parse(tRes.body) as Record<string, unknown>;
        if (tJson && tJson.symbol === symbol) {
          broadcastSseEvent(
            room,
            JSON.stringify({
              e: '24hrTicker',
              E: Date.now(),
              s: tJson.symbol,
              c: tJson.lastPrice,
              p: tJson.priceChange,
              P: tJson.priceChangePercent,
              h: tJson.highPrice,
              l: tJson.lowPrice,
              v: tJson.volume,
              q: tJson.quoteVolume,
            })
          );
        }
      }
      if (kRes.status === 200) {
        const arr = JSON.parse(kRes.body) as unknown[][];
        if (Array.isArray(arr) && arr.length > 0) {
          const latest = arr[arr.length - 1];
          broadcastSseEvent(
            room,
            JSON.stringify({
              e: 'kline',
              E: Date.now(),
              s: symbol,
              k: {
                s: symbol,
                t: latest[0],
                T: latest[6],
                o: latest[1],
                h: latest[2],
                l: latest[3],
                c: latest[4],
                v: latest[5],
                q: latest[7],
                x: false,
              },
            })
          );
        }
      }
    } catch {
      // Non-fatal fallback poll miss
    }
  }, 1500);

  return room;
}

interface CompactMarketTickerItem {
  s: string;
  c: string;
  P: string;
  h: string;
  l: string;
  v: string;
  q: string;
}

interface AllMarketTickerStreamHub {
  clients: Set<express.Response>;
  wsByMarket: { spot: WebSocket | null; futures: WebSocket | null };
  attemptByMarket: { spot: number; futures: number };
  lastMsgAtByMarket: { spot: number; futures: number };
  pendingByMarket: {
    spot: Map<string, CompactMarketTickerItem>;
    futures: Map<string, CompactMarketTickerItem>;
  };
  flushTimer: ReturnType<typeof setInterval> | null;
  restFallbackTimer: ReturnType<typeof setInterval> | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  heartbeatTimer: ReturnType<typeof setInterval> | null;
  reconnectTimers: {
    spot: ReturnType<typeof setTimeout> | null;
    futures: ReturnType<typeof setTimeout> | null;
  };
  closed: boolean;
}

let allMarketTickerHub: AllMarketTickerStreamHub | null = null;

function stopAllMarketTickerHub(): void {
  const hub = allMarketTickerHub;
  if (!hub) return;
  hub.closed = true;
  if (hub.flushTimer) clearInterval(hub.flushTimer);
  if (hub.restFallbackTimer) clearInterval(hub.restFallbackTimer);
  if (hub.cleanupTimer) clearTimeout(hub.cleanupTimer);
  if (hub.heartbeatTimer) clearInterval(hub.heartbeatTimer);
  hub.heartbeatTimer = null;
  for (const m of ['spot', 'futures'] as const) {
    const rt = hub.reconnectTimers[m];
    if (rt) clearTimeout(rt);
    const ws = hub.wsByMarket[m];
    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      try {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      } catch {
        // Ignore close error
      }
      hub.wsByMarket[m] = null;
    }
  }
  allMarketTickerHub = null;
}

function connectAllMarketTickerWs(hub: AllMarketTickerStreamHub, market: 'spot' | 'futures'): void {
  if (hub.closed || typeof WebSocket !== 'function') return;
  if (hub.reconnectTimers[market]) {
    clearTimeout(hub.reconnectTimers[market]!);
    hub.reconnectTimers[market] = null;
  }
  const existing = hub.wsByMarket[market];
  if (existing) {
    existing.onopen = null;
    existing.onmessage = null;
    existing.onerror = null;
    existing.onclose = null;
    try {
      existing.close();
    } catch {
      // Ignore
    }
    hub.wsByMarket[market] = null;
  }

  const bases = market === 'futures' ? FUTURES_WS_UPSTREAMS : SPOT_WS_UPSTREAMS;
  const base = bases[hub.attemptByMarket[market] % bases.length];
  const url = base.endsWith('/ws') ? `${base}/!ticker@arr` : `${base}?streams=!ticker@arr`;

  let ws: WebSocket;
  try {
    ws = new WebSocket(url);
  } catch {
    hub.attemptByMarket[market] += 1;
    hub.reconnectTimers[market] = setTimeout(
      () => connectAllMarketTickerWs(hub, market),
      Math.min(4000, 350 * hub.attemptByMarket[market])
    );
    return;
  }

  hub.wsByMarket[market] = ws;
  const handshakeTimer = setTimeout(() => {
    if (!hub.closed && hub.wsByMarket[market] === ws && ws.readyState !== WebSocket.OPEN) {
      hub.attemptByMarket[market] += 1;
      connectAllMarketTickerWs(hub, market);
    }
  }, 3500);

  ws.onopen = () => {
    clearTimeout(handshakeTimer);
    if (hub.closed || hub.wsByMarket[market] !== ws) return;
    hub.attemptByMarket[market] = 0;
  };

  ws.onmessage = (ev) => {
    if (hub.closed || hub.wsByMarket[market] !== ws || typeof ev.data !== 'string') return;
    hub.lastMsgAtByMarket[market] = Date.now();
    try {
      const parsed = JSON.parse(ev.data) as unknown;
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown }).data)
          ? ((parsed as { data: unknown[] }).data)
          : null;
      if (!arr) return;
      const targetMap = hub.pendingByMarket[market];
      for (let i = 0; i < arr.length; i++) {
        const raw = arr[i] as Record<string, unknown>;
        if (!raw || typeof raw.s !== 'string') continue;
        targetMap.set(raw.s, {
          s: raw.s,
          c: String(raw.c ?? '0'),
          P: String(raw.P ?? '0'),
          h: String(raw.h ?? raw.c ?? '0'),
          l: String(raw.l ?? raw.c ?? '0'),
          v: String(raw.v ?? '0'),
          q: String(raw.q ?? '0'),
        });
      }
    } catch {
      // Ignore malformed array payload
    }
  };

  ws.onerror = () => {
    clearTimeout(handshakeTimer);
  };

  ws.onclose = () => {
    clearTimeout(handshakeTimer);
    if (hub.closed || hub.wsByMarket[market] !== ws) return;
    hub.wsByMarket[market] = null;
    hub.attemptByMarket[market] += 1;
    const delay = Math.min(4000, 250 * Math.pow(1.4, Math.min(hub.attemptByMarket[market], 6)));
    hub.reconnectTimers[market] = setTimeout(() => connectAllMarketTickerWs(hub, market), Math.round(delay));
  };
}

function getOrCreateAllMarketTickerHub(): AllMarketTickerStreamHub {
  if (allMarketTickerHub && !allMarketTickerHub.closed) {
    if (allMarketTickerHub.cleanupTimer) {
      clearTimeout(allMarketTickerHub.cleanupTimer);
      allMarketTickerHub.cleanupTimer = null;
    }
    return allMarketTickerHub;
  }

  const hub: AllMarketTickerStreamHub = {
    clients: new Set(),
    wsByMarket: { spot: null, futures: null },
    attemptByMarket: { spot: 0, futures: 0 },
    lastMsgAtByMarket: { spot: 0, futures: 0 },
    pendingByMarket: { spot: new Map(), futures: new Map() },
    flushTimer: null,
    restFallbackTimer: null,
    cleanupTimer: null,
    heartbeatTimer: null,
    reconnectTimers: { spot: null, futures: null },
    closed: false,
  };

  allMarketTickerHub = hub;
  connectAllMarketTickerWs(hub, 'spot');
  connectAllMarketTickerWs(hub, 'futures');

  hub.flushTimer = setInterval(() => {
    if (hub.closed || hub.clients.size === 0) return;
    for (const market of ['spot', 'futures'] as const) {
      const pending = hub.pendingByMarket[market];
      if (pending.size === 0) continue;
      const items = Array.from(pending.values());
      pending.clear();
      const frame = `data: ${JSON.stringify({ market, items })}\n\n`;
      writeSseFrame(hub.clients, frame);
    }
  }, 350);

  hub.restFallbackTimer = setInterval(async () => {
    if (hub.closed || hub.clients.size === 0) return;
    const now = Date.now();
    for (const market of ['spot', 'futures'] as const) {
      if (now - hub.lastMsgAtByMarket[market] < 3200) continue;
      const pathStr = market === 'futures' ? '/fapi/v1/ticker/24hr' : '/api/v3/ticker/24hr';
      try {
        const res = await fetchBinanceUpstream(market, pathStr);
        if (hub.closed || res.status !== 200) continue;
        const arr = JSON.parse(res.body) as Array<Record<string, unknown>>;
        if (!Array.isArray(arr)) continue;
        const targetMap = hub.pendingByMarket[market];
        for (let i = 0; i < arr.length; i++) {
          const t = arr[i];
          if (!t || typeof t.symbol !== 'string') continue;
          targetMap.set(t.symbol, {
            s: t.symbol,
            c: String(t.lastPrice ?? '0'),
            P: String(t.priceChangePercent ?? '0'),
            h: String(t.highPrice ?? t.lastPrice ?? '0'),
            l: String(t.lowPrice ?? t.lastPrice ?? '0'),
            v: String(t.volume ?? '0'),
            q: String(t.quoteVolume ?? '0'),
          });
        }
        hub.lastMsgAtByMarket[market] = Date.now();
      } catch {
        // Ignore transient fallback poll miss
      }
    }
  }, 3000);

  return hub;
}

export function validateOrderPayloadResult(raw: unknown) {
  return validatePaperOrderRecord(raw, 'order');
}

async function startServer() {
  const app = express();
  const rawProxyHops = process.env.TRUST_PROXY_HOPS;
  const parsedHops = rawProxyHops !== undefined && rawProxyHops !== '' ? Number(rawProxyHops) : 0;
  const trustProxyHops = Number.isInteger(parsedHops) && parsedHops >= 0 && parsedHops <= 5 ? parsedHops : 0;
  app.set('trust proxy', trustProxyHops);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10mb' }));
  app.use((req, res, next) => {
    if (req.body && typeof req.body === 'object') {
      if (hasUnsafeKeys(req.body)) {
        res.status(400).json({
          error: 'Payload mengandung kunci properti terlarang.',
          code: 'UNSAFE_PROTOTYPE_KEY',
          layer: 'L1_SYNTAX',
        });
        return;
      }
      req.body = stripUnsafeKeys(req.body);
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      auth: 'device-local',
      database: 'device-local-only',
      marketData: 'binance',
      timestamp: Date.now(),
    });
  });

  // Real-time SSE stream bridge so browsers behind restricted ISPs/WS-blocks stay connected continuously
  app.get('/api/stream', (req, res) => {
    const streamRes = validateStreamParams({
      symbol: String(req.query.symbol ?? '').trim().toUpperCase(),
      market: String(req.query.market ?? 'spot').trim().toLowerCase(),
      interval: String(req.query.interval ?? '15m').trim(),
    });

    if (!streamRes.ok) {
      res.status(400).json(streamRes);
      return;
    }

    const { symbol, market, interval } = streamRes.value;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(':connected\n\n');

    const room = getOrCreateStreamRoom(symbol, market, interval);
    room.clients.add(res);

    if (!room.heartbeatTimer) {
      room.heartbeatTimer = setInterval(() => {
        writeSseFrame(room.clients, ':ping\n\n');
      }, 15_000);
    }
    let cleaned = false;
    const cleanupClient = () => {
      if (cleaned) return;
      cleaned = true;
      room.clients.delete(res);
      if (room.clients.size === 0 && !room.closed) {
        if (room.heartbeatTimer) {
          clearInterval(room.heartbeatTimer);
          room.heartbeatTimer = null;
        }
        room.cleanupTimer = setTimeout(() => {
          if (room.clients.size === 0 && !room.closed) {
            stopStreamRoom(room);
          }
        }, 10_000);
      }
    };
    res.once('close', cleanupClient);
    res.once('finish', cleanupClient);
  });

  // Shared real-time all-market ticker stream for live Top Volume ranking & price updates
  app.get('/api/market-tickers-stream', (req, res) => {
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.write(':connected\n\n');

    const hub = getOrCreateAllMarketTickerHub();
    hub.clients.add(res);
    if (!hub.heartbeatTimer) {
      hub.heartbeatTimer = setInterval(() => {
        writeSseFrame(hub.clients, ':ping\n\n');
      }, 15_000);
    }

    let cleaned = false;
    const cleanupClient = () => {
      if (cleaned) return;
      cleaned = true;
      hub.clients.delete(res);
      if (hub.clients.size === 0 && !hub.closed) {
        if (hub.heartbeatTimer) {
          clearInterval(hub.heartbeatTimer);
          hub.heartbeatTimer = null;
        }
        hub.cleanupTimer = setTimeout(() => {
          if (hub.clients.size === 0 && !hub.closed) {
            stopAllMarketTickerHub();
          }
        }, 10_000);
      }
    };
    res.once('close', cleanupClient);
    res.once('finish', cleanupClient);
  });

  // Keep-alive Binance REST relay fallback for maximum connection reliability
  app.use('/api/market', rateLimitProxyRequest, limitProxyConcurrency, async (req, res) => {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      res.status(405).json({ error: 'Only GET requests are allowed' });
      return;
    }

    const match = req.url.match(/^\/(spot|futures)(\/[^?]*)(\?.*)?$/);
    if (!match) {
      res.status(400).json({ error: 'Invalid market proxy route' });
      return;
    }
    const market = match[1] as 'spot' | 'futures';
    const rawPath = match[2] || '';
    const query = match[3] || '';

    if (
      !ALLOWED_ENDPOINTS[market].has(rawPath) ||
      rawPath.includes('..') ||
      rawPath.toLowerCase().includes('%2e') ||
      !validateProxyQuery(query, market)
    ) {
      res.status(400).json({ error: 'Unsupported market endpoint or query parameters' });
      return;
    }

    const pathWithQuery = `${rawPath}${query}`;

    try {
      const result = await fetchBinanceUpstream(market, pathWithQuery);
      res.status(result.status).setHeader('Content-Type', result.contentType);
      if (result.retryAfter) res.setHeader('Retry-After', result.retryAfter);
      res.send(result.body);
    } catch {
      res.status(502).json({ error: 'Proxy error reaching market upstream' });
    }
  });

  // Relay /api/financial (paritas penuh dengan serverless) — allowlist ketat
  // seluruh penyedia publik keyless via financial-proxy-core.mjs.
  const finProxyCache = new Map<string, { body: string; contentType: string; expiresAt: number }>();
  const finInFlight = new Map<string, Promise<{ status: number; body: string; contentType: string; retryAfter?: string }>>();
  const MAX_FIN_CACHE_ENTRIES = 512;
  const finSourceQueues = new Map<string, Promise<void>>();
  const finSourceLastAt = new Map<string, number>();
  const FIN_MIN_GAP_MS: Record<string, number> = {
    geckoterminal: 2_300,
    coingecko: 800,
  };
  const FIN_UPSTREAM_TIMEOUT_MS: Record<string, number> = {
    biquote: 15_000,
    worldbank: 15_000,
    coinpaprika: 12_000,
  };

  async function scheduleFinUpstreamFetch(
    sourceId: string,
    fn: () => Promise<{ status: number; body: string; contentType: string; retryAfter?: string }>,
  ): Promise<{ status: number; body: string; contentType: string; retryAfter?: string }> {
    const minGap = FIN_MIN_GAP_MS[sourceId] ?? 0;
    if (minGap <= 0) return fn();
    const prev = finSourceQueues.get(sourceId) ?? Promise.resolve();
    const run = prev
      .catch(() => {})
      .then(async () => {
        const elapsed = Date.now() - (finSourceLastAt.get(sourceId) ?? 0);
        if (elapsed < minGap) {
          await new Promise((r) => setTimeout(r, minGap - elapsed));
        }
        finSourceLastAt.set(sourceId, Date.now());
      });
    finSourceQueues.set(sourceId, run.catch(() => {}));
    await run;
    return fn();
  }

  async function fetchFinUpstreamWithRetry(resolved: {
    sourceId: string;
    upstreamUrl: string;
    headers: Record<string, string>;
  }): Promise<{ status: number; body: string; contentType: string; retryAfter?: string }> {
    const timeoutMs = FIN_UPSTREAM_TIMEOUT_MS[resolved.sourceId] ?? 10_000;
    const maxAttempts = resolved.sourceId === 'geckoterminal' ? 4 : 2;
    let lastResult: { status: number; body: string; contentType: string; retryAfter?: string } = {
      status: 502,
      body: JSON.stringify({ provider: resolved.sourceId, error: 'Upstream timeout' }),
      contentType: 'application/json; charset=utf-8',
    };

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      lastResult = await scheduleFinUpstreamFetch(resolved.sourceId, async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const upstream = await fetch(resolved.upstreamUrl, {
            method: 'GET',
            headers: {
              Accept: 'application/json, application/xml;q=0.9, */*;q=0.5',
              'User-Agent': 'DeddySuperTerminal/2.25.3 (financial-proxy)',
              ...resolved.headers,
            },
            signal: controller.signal,
            redirect: 'error',
          });
          const body = await upstream.text();
          const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
          const retryAfter = upstream.headers.get('retry-after') || undefined;
          return { status: upstream.status, body, contentType, retryAfter };
        } catch (err) {
          const name = err instanceof Error ? err.name : 'error';
          return {
            status: 502,
            body: JSON.stringify({ provider: resolved.sourceId, error: `Sumber tidak dapat dijangkau (${name})` }),
            contentType: 'application/json; charset=utf-8',
          };
        } finally {
          clearTimeout(timeout);
        }
      });

      const retryable = lastResult.status === 429 || lastResult.status === 502 || lastResult.status === 503;
      if (!retryable || attempt === maxAttempts - 1) {
        return lastResult;
      }
      const raSec = lastResult.retryAfter ? Number(lastResult.retryAfter) : NaN;
      const waitMs = Number.isFinite(raSec) && raSec > 0
        ? Math.min(6_000, Math.max(800, raSec * 1000))
        : (lastResult.status === 429 ? 2_200 * (attempt + 1) : 600 * (attempt + 1));
      await new Promise((r) => setTimeout(r, waitMs));
    }
    return lastResult;
  }

  app.use('/api/financial', rateLimitProxyRequest, limitProxyConcurrency, async (req, res) => {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      res.status(405).json({ provider: 'financial', error: 'Hanya GET yang didukung' });
      return;
    }
    const resolved = resolveFinancialProxyRequest(`/api/financial${req.url}`) as
      | { ok: true; sourceId: string; upstreamUrl: string; cacheTtlMs: number; headers: Record<string, string> }
      | { ok: false; status: number; error: string; localOnly?: Record<string, unknown> };
    if (!resolved.ok) {
      if (resolved.localOnly) {
        res.setHeader('X-Data-Provider', String(resolved.localOnly.provider ?? 'financial'));
        res.status(resolved.status).json(resolved.localOnly);
        return;
      }
      res.status(resolved.status).json({ provider: 'financial', error: resolved.error });
      return;
    }

    const cacheKey = resolved.upstreamUrl;
    const now = Date.now();
    const cached = finProxyCache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      res
        .status(200)
        .setHeader('Content-Type', cached.contentType)
        .setHeader('X-Data-Provider', resolved.sourceId)
        .setHeader('X-Data-Cache', 'HIT')
        .send(cached.body);
      return;
    }

    let job = finInFlight.get(cacheKey);
    if (!job) {
      job = fetchFinUpstreamWithRetry(resolved).finally(() => {
        finInFlight.delete(cacheKey);
      });
      finInFlight.set(cacheKey, job);
    }

    const result = await job;
    if (result.status === 200 && resolved.cacheTtlMs > 0) {
      for (const [k, v] of finProxyCache) {
        if (v.expiresAt <= now) finProxyCache.delete(k);
      }
      if (finProxyCache.size >= MAX_FIN_CACHE_ENTRIES) {
        const oldest = finProxyCache.keys().next().value;
        if (oldest) finProxyCache.delete(oldest);
      }
      finProxyCache.set(cacheKey, {
        body: result.body,
        contentType: result.contentType,
        expiresAt: now + resolved.cacheTtlMs,
      });
    }
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('X-Data-Provider', resolved.sourceId);
    res.setHeader('X-Data-Cache', 'MISS');
    if (result.retryAfter) res.setHeader('Retry-After', result.retryAfter);
    res.status(result.status).send(result.body);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        // Sinkronisasi PWA: shell & service worker wajib selalu revalidasi,
        // aset hashed di /assets/ boleh disimpan permanen.
        setHeaders(res, filePath) {
          const base = path.basename(filePath);
          if (
            base === 'sw.js' ||
            base === 'index.html' ||
            base === 'manifest.webmanifest' ||
            /^workbox-.*\.js$/.test(base)
          ) {
            res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    // Vite 8 still injects /@vite/client and calls transport.connect() on port 24678
    // even when hmr: false & ws: false are set in middlewareMode. Strip the connect
    // call while keeping all module exports (updateStyle, removeStyle, etc.) intact.
    if (vite.config.server.hmr === false || vite.config.server.ws === false) {
      app.get('/@vite-plugin-pwa/pwa-entry-point-loaded', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).send('export default function registerDevSW() {}\n');
      });
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const transformed = await vite.transformRequest('/@vite/client');
          if (!transformed?.code) return next();
          const patched = transformed.code
            .replace(
              'transport.connect(createHMRHandler(handleMessage));',
              '/* HMR WebSocket disabled in middlewareMode */',
            )
            .replace(
              'console.debug("[vite] connecting...");',
              'console.debug("[vite] HMR WebSocket disabled.");',
            )
            .replace(
              'else throw new SendBeforeConnectError("send was called before connect");',
              'else return;',
            );
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.status(200).send(patched);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Market Terminal server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
