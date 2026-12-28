import type { Candle } from "./schemas.ts";
import { safeStorage } from "../lib/safe-storage.ts";

export const TWELVEDATA_KEY_STORAGE = "opencharts_twelvedata_key";
const TWELVEDATA_REST = "https://api.twelvedata.com";

export interface ForexMetalDef {
  symbol: string;
  tdSymbol: string;
  category: "FOREX" | "METALS";
  labelEn: string;
  labelAr: string;
  tickSize: number;
}

export const FOREX_AND_METALS: readonly ForexMetalDef[] = [
  // Metals & Energy
  { symbol: "XAUUSD", tdSymbol: "XAU/USD", category: "METALS", labelEn: "Gold", labelAr: "ذهب", tickSize: 0.01 },
  { symbol: "XAGUSD", tdSymbol: "XAG/USD", category: "METALS", labelEn: "Silver", labelAr: "فضة", tickSize: 0.001 },
  { symbol: "XPTUSD", tdSymbol: "XPT/USD", category: "METALS", labelEn: "Platinum", labelAr: "بلاتين", tickSize: 0.01 },
  { symbol: "WTIUSD", tdSymbol: "WTI/USD", category: "METALS", labelEn: "Crude Oil WTI", labelAr: "نفط خام", tickSize: 0.01 },

  // Major Forex
  { symbol: "EURUSD", tdSymbol: "EUR/USD", category: "FOREX", labelEn: "Euro / US Dollar", labelAr: "يورو / دولار", tickSize: 0.00001 },
  { symbol: "GBPUSD", tdSymbol: "GBP/USD", category: "FOREX", labelEn: "Pound / US Dollar", labelAr: "باوند / دولار", tickSize: 0.00001 },
  { symbol: "USDJPY", tdSymbol: "USD/JPY", category: "FOREX", labelEn: "US Dollar / Yen", labelAr: "دولار / ين", tickSize: 0.001 },
  { symbol: "USDCHF", tdSymbol: "USD/CHF", category: "FOREX", labelEn: "US Dollar / Franc", labelAr: "دولار / فرنك", tickSize: 0.00001 },
  { symbol: "AUDUSD", tdSymbol: "AUD/USD", category: "FOREX", labelEn: "Aussie / US Dollar", labelAr: "أسترالي / دولار", tickSize: 0.00001 },
  { symbol: "USDCAD", tdSymbol: "USD/CAD", category: "FOREX", labelEn: "US Dollar / Loonie", labelAr: "دولار / كندي", tickSize: 0.00001 },
  { symbol: "NZDUSD", tdSymbol: "NZD/USD", category: "FOREX", labelEn: "Kiwi / US Dollar", labelAr: "نيوزيلندي / دولار", tickSize: 0.00001 },

  // Cross Forex
  { symbol: "EURGBP", tdSymbol: "EUR/GBP", category: "FOREX", labelEn: "Euro / Pound", labelAr: "يورو / باوند", tickSize: 0.00001 },
  { symbol: "EURJPY", tdSymbol: "EUR/JPY", category: "FOREX", labelEn: "Euro / Yen", labelAr: "يورو / ين", tickSize: 0.001 },
  { symbol: "GBPJPY", tdSymbol: "GBP/JPY", category: "FOREX", labelEn: "Pound / Yen", labelAr: "باوند / ين", tickSize: 0.001 },
  { symbol: "AUDJPY", tdSymbol: "AUD/JPY", category: "FOREX", labelEn: "Aussie / Yen", labelAr: "أسترالي / ين", tickSize: 0.001 },
  { symbol: "EURAUD", tdSymbol: "EUR/AUD", category: "FOREX", labelEn: "Euro / Aussie", labelAr: "يورو / أسترالي", tickSize: 0.00001 },
  { symbol: "EURCAD", tdSymbol: "EUR/CAD", category: "FOREX", labelEn: "Euro / Loonie", labelAr: "يورو / كندي", tickSize: 0.00001 },
  { symbol: "EURCHF", tdSymbol: "EUR/CHF", category: "FOREX", labelEn: "Euro / Franc", labelAr: "يورو / فرنك", tickSize: 0.00001 },
  { symbol: "GBPAUD", tdSymbol: "GBP/AUD", category: "FOREX", labelEn: "Pound / Aussie", labelAr: "باوند / أسترالي", tickSize: 0.00001 },
  { symbol: "GBPCAD", tdSymbol: "GBP/CAD", category: "FOREX", labelEn: "Pound / Loonie", labelAr: "باوند / كندي", tickSize: 0.00001 },
  { symbol: "GBPCHF", tdSymbol: "GBP/CHF", category: "FOREX", labelEn: "Pound / Franc", labelAr: "باوند / فرنك", tickSize: 0.00001 },
  { symbol: "CADJPY", tdSymbol: "CAD/JPY", category: "FOREX", labelEn: "Loonie / Yen", labelAr: "كندي / ين", tickSize: 0.001 },
  { symbol: "CHFJPY", tdSymbol: "CHF/JPY", category: "FOREX", labelEn: "Franc / Yen", labelAr: "فرنك / ين", tickSize: 0.001 },
  { symbol: "USDEGP", tdSymbol: "USD/EGP", category: "FOREX", labelEn: "US Dollar / Egyptian Pound", labelAr: "دولار / جنيه مصري", tickSize: 0.01 },
  { symbol: "USDSAR", tdSymbol: "USD/SAR", category: "FOREX", labelEn: "US Dollar / Saudi Riyal", labelAr: "دولار / ريال سعودي", tickSize: 0.0001 },
  { symbol: "USDAED", tdSymbol: "USD/AED", category: "FOREX", labelEn: "US Dollar / UAE Dirham", labelAr: "دولار / درهم إماراتي", tickSize: 0.0001 },
];

export const FOREX_METAL_MAP = new Map<string, ForexMetalDef>(
  FOREX_AND_METALS.map((d) => [d.symbol, d]),
);

const TD_INTERVAL_MAP: Record<string, string> = {
  "1m": "1min",
  "5m": "5min",
  "15m": "15min",
  "30m": "30min",
  "1h": "1h",
  "4h": "4h",
  "1d": "1day",
  "1w": "1week",
};

export function getTwelveDataApiKey(): string {
  return (safeStorage.getItem(TWELVEDATA_KEY_STORAGE) ?? "").trim();
}

export function setTwelveDataApiKey(key: string): void {
  safeStorage.setItem(TWELVEDATA_KEY_STORAGE, key.trim());
}

const candleCache = new Map<string, { ts: number; candles: Candle[] }>();
const CANDLE_CACHE_TTL_MS = 60_000;

export async function fetchTwelveDataCandles(
  symbol: string,
  timeframe: string,
  limit = 200,
  doFetch: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<Candle[]> {
  const def = FOREX_METAL_MAP.get(symbol);
  const apiKey = getTwelveDataApiKey();
  const interval = TD_INTERVAL_MAP[timeframe];
  if (!def || !apiKey || !interval) return [];

  const cacheKey = `${symbol}:${timeframe}`;
  const cached = candleCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < CANDLE_CACHE_TTL_MS) {
    return cached.candles;
  }

  const outputSize = Math.min(500, Math.max(20, Math.floor(limit)));
  const url = `${TWELVEDATA_REST}/time_series?symbol=${encodeURIComponent(def.tdSymbol)}&interval=${interval}&outputsize=${outputSize}&apikey=${encodeURIComponent(apiKey)}`;
  const res = await doFetch(url);
  if (!res.ok) return cached?.candles ?? [];

  const data = (await res.json()) as {
    status?: string;
    values?: Array<{
      datetime: string;
      open: string;
      high: string;
      low: string;
      close: string;
      volume?: string;
    }>;
  };
  if (data.status === "error" || !Array.isArray(data.values)) {
    return cached?.candles ?? [];
  }

  const candles: Candle[] = data.values
    .map((v) => ({
      time: Math.floor(new Date(v.datetime.replace(" ", "T") + (v.datetime.includes("Z") ? "" : "Z")).getTime() / 1000),
      open: Number(v.open),
      high: Number(v.high),
      low: Number(v.low),
      close: Number(v.close),
      volume: Number(v.volume ?? 0),
    }))
    .filter((c) => Number.isFinite(c.time) && Number.isFinite(c.close))
    .sort((a, b) => a.time - b.time);

  candleCache.set(cacheKey, { ts: Date.now(), candles });
  return candles;
}

export async function fetchTwelveDataQuote(
  symbol: string,
  doFetch: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<{ bid: number; ask: number; timestamp: number } | null> {
  const def = FOREX_METAL_MAP.get(symbol);
  const apiKey = getTwelveDataApiKey();
  if (!def || !apiKey) return null;

  const url = `${TWELVEDATA_REST}/price?symbol=${encodeURIComponent(def.tdSymbol)}&apikey=${encodeURIComponent(apiKey)}`;
  const res = await doFetch(url);
  if (!res.ok) return null;

  const data = (await res.json()) as { price?: string };
  const mid = Number(data.price);
  if (!Number.isFinite(mid) || mid <= 0) return null;
  const halfSpread = def.tickSize;
  return {
    bid: mid - halfSpread,
    ask: mid + halfSpread,
    timestamp: Date.now(),
  };
}
