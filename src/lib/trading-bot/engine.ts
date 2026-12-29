import type { Candle } from "../../services/schemas.ts";
import { safeStorage } from "../safe-storage.ts";
import { evaluateCustomRules, type BotManagement, type CustomRule, type RuleLogic } from "./customRules.ts";

export type BotLevel = "scalp" | "intraday" | "swing";
export type BotStrategy = "ema_rsi" | "ema_macd_rsi" | "bb_rsi_atr";
export type BotPlan = "conservative" | "balanced" | "aggressive";
export type BotTimeframe = "1m" | "5m" | "15m" | "1h" | "4h";

export interface BotLevelSpec {
  id: BotLevel;
  emoji: string;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  defaultTimeframe: BotTimeframe;
  timeframes: BotTimeframe[];
  maxHoldMs: number;
  baseTpPct: number;
  baseSlPct: number;
  baseCooldownMs: number;
}

export interface BotStrategySpec {
  id: BotStrategy;
  order: number;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
}

export interface BotPlanSpec {
  id: BotPlan;
  badge: string;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  lotSize: number;
  tpMultiplier: number;
  slMultiplier: number;
  cooldownMultiplier: number;
}

export const BOT_LEVELS: Record<BotLevel, BotLevelSpec> = {
  scalp: {
    id: "scalp",
    emoji: "⚡",
    labelAr: "سريع جداً (Scalping)",
    labelEn: "Ultra Fast (Scalping)",
    descAr: "يخطف ويجري — صفقات سريعة بالدقائق",
    descEn: "Grab & go — quick trades lasting minutes",
    defaultTimeframe: "1m",
    timeframes: ["1m", "5m"],
    maxHoldMs: 30 * 60 * 1000,
    baseTpPct: 0.35,
    baseSlPct: 0.2,
    baseCooldownMs: 2 * 60 * 1000,
  },
  intraday: {
    id: "intraday",
    emoji: "📈",
    labelAr: "متوسط (Intraday)",
    labelEn: "Medium (Intraday)",
    descAr: "موجات متوسطة/طويلة (1 – 4 ساعات)",
    descEn: "Medium swings (1 – 4 hours)",
    defaultTimeframe: "15m",
    timeframes: ["15m", "1h"],
    maxHoldMs: 4 * 60 * 60 * 1000,
    baseTpPct: 1.0,
    baseSlPct: 0.5,
    baseCooldownMs: 10 * 60 * 1000,
  },
  swing: {
    id: "swing",
    emoji: "🕰️",
    labelAr: "بعيد المدى (Swing)",
    labelEn: "Long Term (Swing)",
    descAr: "صفقات طويلة تصل إلى 10 ساعات",
    descEn: "Long trades lasting up to 10 hours",
    defaultTimeframe: "1h",
    timeframes: ["1h", "4h"],
    maxHoldMs: 10 * 60 * 60 * 1000,
    baseTpPct: 2.2,
    baseSlPct: 1.1,
    baseCooldownMs: 30 * 60 * 1000,
  },
};

export const BOT_STRATEGIES: Record<BotStrategy, BotStrategySpec> = {
  ema_rsi: {
    id: "ema_rsi",
    order: 1,
    labelAr: "الاستراتيجية 1: EMA + RSI",
    labelEn: "Strategy 1: EMA + RSI",
    descAr: "تقاطع متوسطين متحركين مع فلتر زخم RSI",
    descEn: "Dual EMA crossover filtered by RSI momentum",
  },
  ema_macd_rsi: {
    id: "ema_macd_rsi",
    order: 2,
    labelAr: "الاستراتيجية 2: EMA + MACD + RSI",
    labelEn: "Strategy 2: EMA + MACD + RSI",
    descAr: "تأكيد اتجاه + هيستوجرام MACD لتقليل الإشارات الكاذبة",
    descEn: "Trend + MACD histogram confirmation for cleaner entries",
  },
  bb_rsi_atr: {
    id: "bb_rsi_atr",
    order: 3,
    labelAr: "الاستراتيجية 3: Bollinger + RSI + ATR",
    labelEn: "Strategy 3: Bollinger + RSI + ATR",
    descAr: "ارتداد من حدود بولينجر مع حساب وقف/هدف ديناميكي بـ ATR",
    descEn: "Bollinger Band bounces with dynamic ATR-based risk",
  },
};

export const BOT_PLANS: Record<BotPlan, BotPlanSpec> = {
  conservative: {
    id: "conservative",
    badge: "🟢",
    labelAr: "خطة محافظة (أمان أعلى)",
    labelEn: "Conservative (Lower Risk)",
    descAr: "حجم صغير 0.05 لوت • تهدئة أطول",
    descEn: "Small 0.05 lot • longer cooldown",
    lotSize: 0.05,
    tpMultiplier: 1.0,
    slMultiplier: 0.85,
    cooldownMultiplier: 1.5,
  },
  balanced: {
    id: "balanced",
    badge: "🟡",
    labelAr: "خطة متوازنة (موصى بها)",
    labelEn: "Balanced (Recommended)",
    descAr: "حجم متوسط 0.10 لوت • نسبة 1:2",
    descEn: "Medium 0.10 lot • 1:2 R:R",
    lotSize: 0.1,
    tpMultiplier: 1.0,
    slMultiplier: 1.0,
    cooldownMultiplier: 1.0,
  },
  aggressive: {
    id: "aggressive",
    badge: "🔴",
    labelAr: "خطة سريعة / هجومية",
    labelEn: "Aggressive (Faster)",
    descAr: "حجم أكبر 0.25 لوت • دخول أسرع",
    descEn: "Larger 0.25 lot • shorter cooldown",
    lotSize: 0.25,
    tpMultiplier: 1.25,
    slMultiplier: 1.2,
    cooldownMultiplier: 0.5,
  },
};

export interface BotInstance {
  id: string;
  name?: string;
  description?: string;
  symbol: string;
  level: BotLevel;
  timeframe: BotTimeframe;
  strategy: BotStrategy;
  plan: BotPlan;
  mode?: "normal" | "binary";
  binaryAmount?: number;
  binaryExpiryMs?: number;
  customLogic?: RuleLogic;
  customRules?: CustomRule[];
  management?: BotManagement;
  lotSize: number;
  tpPct: number;
  slPct: number;
  maxHoldMs: number;
  cooldownMs: number;
  enabled: boolean;
  createdAt: number;
  lastSignalAt: number;
  lastReasonAr?: string;
  lastReasonEn?: string;
  tradesCount: number;
}

export interface BotLogEntry {
  id: string;
  botId: string;
  symbol: string;
  time: number;
  action: "BUY" | "SELL" | "CLOSE" | "INFO";
  messageAr: string;
  messageEn: string;
}

const BOTS_STORAGE_KEY = "opencharts_trading_bots_v1";
const LOGS_STORAGE_KEY = "opencharts_trading_bot_logs_v1";

export function defaultBinaryExpiryForLevel(level: BotLevel): number {
  if (level === "scalp") return 60_000; // 1m
  if (level === "intraday") return 15 * 60_000; // 15m
  return 4 * 60 * 60_000; // 4h
}

export function createBotInstance(params: {
  symbol: string;
  level: BotLevel;
  timeframe?: BotTimeframe;
  strategy: BotStrategy;
  plan: BotPlan;
  lotSize?: number;
  mode?: "normal" | "binary";
  binaryAmount?: number;
  binaryExpiryMs?: number;
}): BotInstance {
  const lv = BOT_LEVELS[params.level];
  const pl = BOT_PLANS[params.plan];
  const mode = params.mode ?? "normal";
  return {
    id: `bot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    symbol: params.symbol,
    level: params.level,
    timeframe: params.timeframe ?? lv.defaultTimeframe,
    strategy: params.strategy,
    plan: params.plan,
    mode,
    binaryAmount: mode === "binary" ? (params.binaryAmount && params.binaryAmount > 0 ? params.binaryAmount : 50) : undefined,
    binaryExpiryMs:
      mode === "binary"
        ? (params.binaryExpiryMs && params.binaryExpiryMs >= 60_000
            ? params.binaryExpiryMs
            : defaultBinaryExpiryForLevel(params.level))
        : undefined,
    lotSize: params.lotSize && params.lotSize > 0 ? params.lotSize : pl.lotSize,
    tpPct: Number((lv.baseTpPct * pl.tpMultiplier).toFixed(2)),
    slPct: Number((lv.baseSlPct * pl.slMultiplier).toFixed(2)),
    maxHoldMs: lv.maxHoldMs,
    cooldownMs: Math.round(lv.baseCooldownMs * pl.cooldownMultiplier),
    enabled: true,
    createdAt: Date.now(),
    lastSignalAt: 0,
    tradesCount: 0,
  };
}

export function loadBots(): BotInstance[] {
  try {
    const raw = safeStorage.getItem(BOTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBots(bots: BotInstance[]): void {
  try {
    safeStorage.setItem(BOTS_STORAGE_KEY, JSON.stringify(bots));
  } catch {
    // Ignore storage quota issues
  }
}

export function loadBotLogs(): BotLogEntry[] {
  try {
    const raw = safeStorage.getItem(LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveBotLogs(logs: BotLogEntry[]): void {
  try {
    safeStorage.setItem(LOGS_STORAGE_KEY, JSON.stringify(logs.slice(0, 60)));
  } catch {
    // Ignore
  }
}

// ── Technical Indicator Math ─────────────────────────────────────

function calcEma(values: number[], period: number): number[] {
  if (values.length < period) return [];
  const k = 2 / (period + 1);
  const out = new Array<number>(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i]!;
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i]! * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

function calcRsi(values: number[], period = 14): number | null {
  if (values.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const diff = values[i]! - values[i - 1]!;
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calcMacdHistogram(values: number[]): { hist: number; prevHist: number } | null {
  if (values.length < 36) return null;
  const fast = calcEma(values, 12);
  const slow = calcEma(values, 26);
  const macdLine: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (Number.isFinite(fast[i]) && Number.isFinite(slow[i])) {
      macdLine.push(fast[i]! - slow[i]!);
    }
  }
  if (macdLine.length < 11) return null;
  const sig = calcEma(macdLine, 9);
  const lastIdx = macdLine.length - 1;
  const hist = macdLine[lastIdx]! - sig[lastIdx]!;
  const prevHist = macdLine[lastIdx - 1]! - sig[lastIdx - 1]!;
  if (!Number.isFinite(hist) || !Number.isFinite(prevHist)) return null;
  return { hist, prevHist };
}

function calcBollinger(values: number[], period = 20, mult = 2): { upper: number; lower: number; mid: number } | null {
  if (values.length < period) return null;
  const slice = values.slice(-period);
  const mid = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((sum, v) => sum + (v - mid) ** 2, 0) / period;
  const std = Math.sqrt(variance);
  return { upper: mid + mult * std, lower: mid - mult * std, mid };
}

function calcAtr(candles: Candle[], period = 14): number | null {
  if (candles.length <= period) return null;
  let sum = 0;
  for (let i = candles.length - period; i < candles.length; i++) {
    const c = candles[i]!;
    const prev = candles[i - 1]!;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - prev.close), Math.abs(c.low - prev.close));
    sum += tr;
  }
  return sum / period;
}

export interface BotSignal {
  side: "BUY" | "SELL";
  reasonAr: string;
  reasonEn: string;
  stopLoss?: number;
  takeProfit?: number;
}

export function evaluateBotSignal(bot: BotInstance, candles: Candle[]): BotSignal | null {
  if (candles.length < 55) return null;
  const closes = candles.map((c) => c.close);
  const lastPrice = closes[closes.length - 1]!;
  if (!Number.isFinite(lastPrice) || lastPrice <= 0) return null;

  const fastPeriod = bot.level === "scalp" ? 5 : bot.level === "intraday" ? 9 : 21;
  const slowPeriod = bot.level === "scalp" ? 13 : bot.level === "intraday" ? 21 : 50;
  const rsi = calcRsi(closes, 14);
  if (rsi === null) return null;

  const defaultSl = (side: "BUY" | "SELL") =>
    side === "BUY" ? lastPrice * (1 - bot.slPct / 100) : lastPrice * (1 + bot.slPct / 100);
  const defaultTp = (side: "BUY" | "SELL") =>
    side === "BUY" ? lastPrice * (1 + bot.tpPct / 100) : lastPrice * (1 - bot.tpPct / 100);

  // If this bot was imported with custom JSON rules, evaluate them directly (safe, no eval)
  if (bot.customRules && bot.customRules.length > 0) {
    const customHit = evaluateCustomRules(bot.customRules, bot.customLogic ?? "ALL", candles);
    if (!customHit) return null;
    return {
      side: customHit.side,
      reasonAr: customHit.reasonAr,
      reasonEn: customHit.reasonEn,
      stopLoss: defaultSl(customHit.side),
      takeProfit: defaultTp(customHit.side),
    };
  }

  if (bot.strategy === "ema_rsi") {
    const fast = calcEma(closes, fastPeriod);
    const slow = calcEma(closes, slowPeriod);
    const i = closes.length - 1;
    const prevFast = fast[i - 1]!;
    const prevSlow = slow[i - 1]!;
    const curFast = fast[i]!;
    const curSlow = slow[i]!;
    if (prevFast <= prevSlow && curFast > curSlow && rsi >= 42 && rsi <= 70) {
      return {
        side: "BUY",
        reasonAr: `تقاطع EMA${fastPeriod}/${slowPeriod} صاعد + RSI=${rsi.toFixed(1)}`,
        reasonEn: `EMA${fastPeriod}/${slowPeriod} bullish cross + RSI=${rsi.toFixed(1)}`,
        stopLoss: defaultSl("BUY"),
        takeProfit: defaultTp("BUY"),
      };
    }
    if (prevFast >= prevSlow && curFast < curSlow && rsi >= 30 && rsi <= 58) {
      return {
        side: "SELL",
        reasonAr: `تقاطع EMA${fastPeriod}/${slowPeriod} هابط + RSI=${rsi.toFixed(1)}`,
        reasonEn: `EMA${fastPeriod}/${slowPeriod} bearish cross + RSI=${rsi.toFixed(1)}`,
        stopLoss: defaultSl("SELL"),
        takeProfit: defaultTp("SELL"),
      };
    }
    return null;
  }

  if (bot.strategy === "ema_macd_rsi") {
    const fast = calcEma(closes, fastPeriod);
    const slow = calcEma(closes, slowPeriod);
    const macd = calcMacdHistogram(closes);
    if (!macd) return null;
    const i = closes.length - 1;
    if (fast[i]! > slow[i]! && macd.prevHist <= 0 && macd.hist > 0 && rsi < 70) {
      return {
        side: "BUY",
        reasonAr: `تأكيد EMA صاعد + تحول MACD لموجب + RSI=${rsi.toFixed(1)}`,
        reasonEn: `Bullish EMA + MACD flipped positive + RSI=${rsi.toFixed(1)}`,
        stopLoss: defaultSl("BUY"),
        takeProfit: defaultTp("BUY"),
      };
    }
    if (fast[i]! < slow[i]! && macd.prevHist >= 0 && macd.hist < 0 && rsi > 30) {
      return {
        side: "SELL",
        reasonAr: `تأكيد EMA هابط + تحول MACD لسالب + RSI=${rsi.toFixed(1)}`,
        reasonEn: `Bearish EMA + MACD flipped negative + RSI=${rsi.toFixed(1)}`,
        stopLoss: defaultSl("SELL"),
        takeProfit: defaultTp("SELL"),
      };
    }
    return null;
  }

  // bb_rsi_atr
  const bb = calcBollinger(closes, 20, 2);
  const atr = calcAtr(candles, 14);
  if (!bb) return null;
  const slDist = atr && atr > 0 ? atr * 1.5 : lastPrice * (bot.slPct / 100);
  const tpDist = atr && atr > 0 ? atr * 3.0 : lastPrice * (bot.tpPct / 100);

  if (lastPrice <= bb.lower && rsi <= 36) {
    return {
      side: "BUY",
      reasonAr: `ارتداد من حد بولينجر السفلي + RSI=${rsi.toFixed(1)} (ATR)`,
      reasonEn: `Lower Bollinger bounce + RSI=${rsi.toFixed(1)} (ATR)`,
      stopLoss: lastPrice - slDist,
      takeProfit: lastPrice + tpDist,
    };
  }
  if (lastPrice >= bb.upper && rsi >= 64) {
    return {
      side: "SELL",
      reasonAr: `ارتداد من حد بولينجر العلوي + RSI=${rsi.toFixed(1)} (ATR)`,
      reasonEn: `Upper Bollinger bounce + RSI=${rsi.toFixed(1)} (ATR)`,
      stopLoss: lastPrice + slDist,
      takeProfit: lastPrice - tpDist,
    };
  }
  return null;
}
