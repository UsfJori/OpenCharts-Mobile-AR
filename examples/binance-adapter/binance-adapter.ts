import type {
  CandleRequest,
  ConnectionState,
  MarketDataSource,
  MarketEvent,
  OpenChartsAdapter,
  Quote,
  Unsubscribe,
} from "../../src/adapter/types.ts";
import type { Candle, Symbol } from "../../src/services/schemas.ts";
import { safeStorage } from "../../src/lib/safe-storage.ts";
import {
  FOREX_AND_METALS,
  FOREX_METAL_MAP,
  fetchTwelveDataCandles,
  fetchTwelveDataQuote,
} from "../../src/services/twelveData.ts";

/**
 * Live market-data adapter combining:
 *   1. ALL active Binance USDT spot pairs (fetched dynamically from exchangeInfo, cached 6h)
 *   2. Curated Forex & Metals pairs via Twelve Data (when user configures a free API key)
 */

const REST_BASE = "https://api.binance.com/api/v3";
const WS_BASE = "wss://stream.binance.com:9443/stream";
const EXCHANGE_CACHE_KEY = "opencharts_binance_symbols_v1";
const EXCHANGE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

type SymbolEntry = {
  pair: string;
  label: string;
  tickSize: number;
  category: "CRYPTO" | "FOREX" | "METALS";
};

/** Default core crypto symbols always available instantly even before exchangeInfo resolves. */
const DEFAULT_CRYPTO_MAP: Record<string, SymbolEntry> = {
  BTCUSD: { pair: "BTCUSDT", label: "Bitcoin • بيتكوين", tickSize: 0.01, category: "CRYPTO" },
  ETHUSD: { pair: "ETHUSDT", label: "Ethereum • إيثيريوم", tickSize: 0.01, category: "CRYPTO" },
  SOLUSD: { pair: "SOLUSDT", label: "Solana • سولانا", tickSize: 0.01, category: "CRYPTO" },
  BNBUSD: { pair: "BNBUSDT", label: "BNB • باينانس", tickSize: 0.01, category: "CRYPTO" },
  XRPUSD: { pair: "XRPUSDT", label: "XRP • ريبل", tickSize: 0.0001, category: "CRYPTO" },
  ADAUSD: { pair: "ADAUSDT", label: "Cardano • كاردانو", tickSize: 0.0001, category: "CRYPTO" },
  DOGEUSD: { pair: "DOGEUSDT", label: "Dogecoin • دوج كوين", tickSize: 0.00001, category: "CRYPTO" },
  LINKUSD: { pair: "LINKUSDT", label: "Chainlink • تشين لينك", tickSize: 0.001, category: "CRYPTO" },
  AVAXUSD: { pair: "AVAXUSDT", label: "Avalanche • أفالانش", tickSize: 0.01, category: "CRYPTO" },
  SUIUSD: { pair: "SUIUSDT", label: "Sui • سوي", tickSize: 0.0001, category: "CRYPTO" },
  TONUSD: { pair: "TONUSDT", label: "Toncoin • تون", tickSize: 0.001, category: "CRYPTO" },
  SHIBUSD: { pair: "SHIBUSDT", label: "Shiba Inu • شيبا", tickSize: 0.00000001, category: "CRYPTO" },
  PEPEUSD: { pair: "PEPEUSDT", label: "Pepe • بيبي", tickSize: 0.00000001, category: "CRYPTO" },
  LTCUSD: { pair: "LTCUSDT", label: "Litecoin • لايت كوين", tickSize: 0.01, category: "CRYPTO" },
  TRXUSD: { pair: "TRXUSDT", label: "TRON • ترون", tickSize: 0.0001, category: "CRYPTO" },
  DOTUSD: { pair: "DOTUSDT", label: "Polkadot • بولكادوت", tickSize: 0.001, category: "CRYPTO" },
  NEARUSD: { pair: "NEARUSDT", label: "NEAR • نير", tickSize: 0.001, category: "CRYPTO" },
  APTUSD: { pair: "APTUSDT", label: "Aptos • أبتوس", tickSize: 0.001, category: "CRYPTO" },
  ARBUSD: { pair: "ARBUSDT", label: "Arbitrum • أربيتروم", tickSize: 0.0001, category: "CRYPTO" },
  OPUSD: { pair: "OPUSDT", label: "Optimism • أوبتيميزم", tickSize: 0.0001, category: "CRYPTO" },
  PAXGUSD: { pair: "PAXGUSDT", label: "PAX Gold • ذهب رقمي", tickSize: 0.01, category: "METALS" },
};

const SYMBOL_MAP: Record<string, SymbolEntry> = { ...DEFAULT_CRYPTO_MAP };
for (const fm of FOREX_AND_METALS) {
  SYMBOL_MAP[fm.symbol] = {
    pair: fm.tdSymbol,
    label: `${fm.labelEn} • ${fm.labelAr}`,
    tickSize: fm.tickSize,
    category: fm.category,
  };
}

const PAIR_TO_SYMBOL = new Map<string, string>(
  Object.entries(SYMBOL_MAP)
    .filter(([, v]) => v.category === "CRYPTO" || v.pair.endsWith("USDT"))
    .map(([symbol, { pair }]) => [pair.toUpperCase(), symbol]),
);

const LIVE_STREAM_DEFAULTS = Object.keys(DEFAULT_CRYPTO_MAP);
const INTERVALS = new Set(["1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"]);

function registerCryptoPair(baseAsset: string, tickSize: number): string {
  const symbol = `${baseAsset}USD`;
  const pair = `${baseAsset}USDT`;
  if (!(symbol in SYMBOL_MAP)) {
    SYMBOL_MAP[symbol] = {
      pair,
      label: `${baseAsset} / USDT`,
      tickSize: Number.isFinite(tickSize) && tickSize > 0 ? tickSize : 0.0001,
      category: "CRYPTO",
    };
  }
  PAIR_TO_SYMBOL.set(pair.toUpperCase(), symbol);
  return symbol;
}

// ── Pure helpers (exported for tests) ─────────────────────

export function toBinancePair(symbol: string): string | null {
  const entry = SYMBOL_MAP[symbol];
  if (entry && entry.pair.endsWith("USDT")) return entry.pair;
  if (symbol.endsWith("USD") && !FOREX_METAL_MAP.has(symbol)) {
    return `${symbol.slice(0, -3)}USDT`;
  }
  return null;
}

export function fromBinancePair(pair: string): string | null {
  const upper = pair.toUpperCase();
  const known = PAIR_TO_SYMBOL.get(upper);
  if (known) return known;
  if (upper.endsWith("USDT")) {
    return `${upper.slice(0, -4)}USD`;
  }
  return null;
}

export type BinanceKline = [
  openTime: number,
  open: string,
  high: string,
  low: string,
  close: string,
  volume: string,
  ...rest: unknown[],
];

export function klineToCandle(kline: BinanceKline): Candle {
  return {
    time: Math.floor(kline[0] / 1000),
    open: Number(kline[1]),
    high: Number(kline[2]),
    low: Number(kline[3]),
    close: Number(kline[4]),
    volume: Number(kline[5]),
  };
}

export function buildKlineUrl(request: CandleRequest): string | null {
  const pair = toBinancePair(request.symbol);
  if (!pair || !INTERVALS.has(request.timeframe)) return null;

  const params = new URLSearchParams({ symbol: pair, interval: request.timeframe });
  params.set("limit", String(Math.min(1000, Math.max(1, Math.floor(request.limit ?? 500)))));
  if (request.fromMs != null) params.set("startTime", String(Math.floor(request.fromMs)));
  if (request.toMs != null) params.set("endTime", String(Math.floor(request.toMs) - 1));
  return `${REST_BASE}/klines?${params.toString()}`;
}

export function buildStreamUrl(symbols: readonly string[]): string {
  const streams = symbols
    .map((s) => toBinancePair(s))
    .filter((pair): pair is string => pair !== null)
    .map((pair) => `${pair.toLowerCase()}@bookTicker`)
    .join("/");
  return `${WS_BASE}?streams=${streams}`;
}

function symbolSpec(name: string, entry: SymbolEntry): Symbol {
  return {
    id: name,
    name,
    displayName: entry.label,
    category: entry.category,
    contractSize: entry.category === "FOREX" ? 100000 : 1,
    tickSize: entry.tickSize,
    tickValue: entry.tickSize,
    marginPercent: entry.category === "FOREX" ? 1 : 1,
    maxLeverage: 100,
    commission: 0,
    swapLong: 0,
    swapShort: 0,
    tradingHoursStart: null,
    tradingHoursEnd: null,
    isActive: true,
  } as Symbol;
}

export interface BinanceOptions {
  /** Restrict to a subset of the symbols above. */
  symbols?: string[];
  /** Injected in tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Injected in tests; defaults to the global WebSocket. */
  webSocketImpl?: typeof WebSocket;
}

async function loadAllBinanceUsdtSymbols(doFetch: typeof fetch): Promise<void> {
  try {
    const raw = safeStorage.getItem(EXCHANGE_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { ts: number; items: Array<[string, number]> };
      if (Date.now() - parsed.ts < EXCHANGE_CACHE_TTL_MS && Array.isArray(parsed.items)) {
        for (const [base, tick] of parsed.items) registerCryptoPair(base, tick);
        return;
      }
    }
  } catch {
    // Ignore cache parse error and fetch fresh
  }

  try {
    const res = await doFetch(`${REST_BASE}/exchangeInfo?permissions=SPOT`);
    if (!res.ok) return;
    const data = (await res.json()) as {
      symbols?: Array<{
        baseAsset: string;
        quoteAsset: string;
        status: string;
        filters?: Array<{ filterType: string; tickSize?: string }>;
      }>;
    };
    if (!Array.isArray(data.symbols)) return;

    const items: Array<[string, number]> = [];
    for (const s of data.symbols) {
      if (s.status !== "TRADING" || s.quoteAsset !== "USDT") continue;
      if (s.baseAsset.endsWith("UP") || s.baseAsset.endsWith("DOWN") || s.baseAsset.endsWith("BULL") || s.baseAsset.endsWith("BEAR")) {
        continue;
      }
      const priceFilter = s.filters?.find((f) => f.filterType === "PRICE_FILTER");
      const tick = Number(priceFilter?.tickSize ?? 0.0001);
      registerCryptoPair(s.baseAsset, tick);
      items.push([s.baseAsset, tick]);
    }
    try {
      safeStorage.setItem(EXCHANGE_CACHE_KEY, JSON.stringify({ ts: Date.now(), items }));
    } catch {
      // Storage quota full — harmless
    }
  } catch {
    // Keep default crypto list offline
  }
}

export function createBinanceMarketData(options: BinanceOptions = {}): MarketDataSource {
  const restricted = options.symbols?.filter((s) => s in SYMBOL_MAP);
  const streamNames = restricted ?? LIVE_STREAM_DEFAULTS;
  const doFetch = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const SocketImpl = options.webSocketImpl ?? globalThis.WebSocket;

  const handlers = new Set<(event: MarketEvent) => void>();
  const stateListeners = new Set<(state: ConnectionState) => void>();
  let socket: WebSocket | null = null;
  let state: ConnectionState = "disconnected";
  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let closedByUs = false;
  let symbolsLoaded = false;

  const setState = (next: ConnectionState) => {
    if (state === next) return;
    state = next;
    for (const listener of [...stateListeners]) {
      try {
        listener(next);
      } catch (err) {
        console.error("[binance] connection listener threw", err);
      }
    }
  };

  const emit = (event: MarketEvent) => {
    for (const handler of [...handlers]) {
      try {
        handler(event);
      } catch (err) {
        console.error("[binance] subscriber threw", err);
      }
    }
  };

  const open = () => {
    if (socket || streamNames.length === 0) return;
    closedByUs = false;
    setState(reconnectAttempt === 0 ? "connecting" : "reconnecting");

    socket = new SocketImpl(buildStreamUrl(streamNames));

    socket.onopen = () => {
      reconnectAttempt = 0;
      setState("connected");
    };

    socket.onmessage = (message: MessageEvent) => {
      try {
        const payload = JSON.parse(String(message.data)) as {
          data?: { s?: string; b?: string; a?: string };
        };
        const data = payload.data;
        if (!data?.s || data.b == null || data.a == null) return;
        const symbol = fromBinancePair(data.s);
        if (!symbol) return;
        emit({
          type: "tick",
          symbol,
          bid: Number(data.b),
          ask: Number(data.a),
          timestamp: Date.now(),
        });
      } catch {
        // Ignore malformed frame
      }
    };

    socket.onclose = () => {
      socket = null;
      if (closedByUs) {
        setState("disconnected");
        return;
      }
      setState("reconnecting");
      const delay = Math.min(30_000, 1_000 * 2 ** reconnectAttempt);
      reconnectAttempt += 1;
      reconnectTimer = setTimeout(open, delay);
    };

    socket.onerror = () => {};
  };

  return {
    getSymbols: async () => {
      if (!restricted && !symbolsLoaded) {
        symbolsLoaded = true;
        await loadAllBinanceUsdtSymbols(doFetch);
      }
      const keys = restricted ?? Object.keys(SYMBOL_MAP);
      return keys.map((name) => symbolSpec(name, SYMBOL_MAP[name]!));
    },

    getCandles: async (request: CandleRequest): Promise<Candle[]> => {
      if (FOREX_METAL_MAP.has(request.symbol)) {
        return fetchTwelveDataCandles(request.symbol, request.timeframe, request.limit ?? 200, doFetch);
      }
      const url = buildKlineUrl(request);
      if (!url) return [];
      const response = await doFetch(url);
      if (!response.ok) {
        throw new Error(`Binance klines failed: ${response.status} ${response.statusText}`);
      }
      const rows = (await response.json()) as BinanceKline[];
      if (!Array.isArray(rows)) return [];
      return rows.map(klineToCandle).filter((c) => Number.isFinite(c.close));
    },

    getQuote: async (symbol: string): Promise<Quote | null> => {
      if (FOREX_METAL_MAP.has(symbol)) {
        const q = await fetchTwelveDataQuote(symbol, doFetch);
        return q ? { symbol, ...q } : null;
      }
      const pair = toBinancePair(symbol);
      if (!pair) return null;
      const response = await doFetch(`${REST_BASE}/ticker/bookTicker?symbol=${pair}`);
      if (!response.ok) return null;
      const data = (await response.json()) as { bidPrice?: string; askPrice?: string };
      if (data.bidPrice == null || data.askPrice == null) return null;
      return {
        symbol,
        bid: Number(data.bidPrice),
        ask: Number(data.askPrice),
        timestamp: Date.now(),
      };
    },

    subscribe: (handler: (event: MarketEvent) => void): Unsubscribe => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },

    connect: () => open(),

    disconnect: () => {
      closedByUs = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      socket?.close();
      socket = null;
      setState("disconnected");
    },

    getConnectionState: () => state,

    onConnectionChange: (listener) => {
      stateListeners.add(listener);
      listener(state);
      return () => {
        stateListeners.delete(listener);
      };
    },
  };
}

export async function createBinancePaperAdapter(
  options: BinanceOptions = {},
): Promise<OpenChartsAdapter> {
  const [{ createDemoAdapter }, engine] = await Promise.all([
    import("../../src/adapter/demo.ts"),
    import("../../src/services/demo/engine.ts"),
  ]);

  const marketData = createBinanceMarketData(options);
  const paper = createDemoAdapter();

  marketData.subscribe((event) => {
    if (event.type !== "tick") return;
    engine.mark(event.symbol, (event.bid + event.ask) / 2);
  });

  return {
    name: "binance-paper",
    marketData,
    trading: paper.trading,
    storage: paper.storage,
  };
}
