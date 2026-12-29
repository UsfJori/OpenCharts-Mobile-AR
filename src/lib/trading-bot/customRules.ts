import type { Candle } from "../../services/schemas.ts";
import type { BotInstance, BotLevel, BotPlan, BotStrategy, BotTimeframe } from "./engine.ts";

export type RuleLogic = "ALL" | "ANY";

export type CustomRule =
  | { type: "ema_cross"; fast: number; slow: number }
  | { type: "ema_trend"; fast: number; slow: number }
  | { type: "rsi_threshold"; period: number; buyBelow: number; sellAbove: number }
  | { type: "macd_cross"; fast?: number; slow?: number; signal?: number }
  | { type: "bb_bounce"; period: number; stdDev: number }
  | { type: "bb_breakout"; period: number; stdDev: number };

export interface BotManagement {
  /** Sell early automatically when cash-out profit reaches this % of stake (requires > 15s left). */
  earlyCashOutProfitPct?: number;
  /** Automatically roll over a losing trade near expiry (up to maxRollovers). */
  rolloverOnLoss?: boolean;
  maxRollovers?: number;
  /** Seconds left before expiry when rollover may trigger (must be > 15s). */
  rolloverWindowSec?: number;
  /** Automatically open one Double Up on a losing trade that moved against entry. */
  doubleUpOnLoss?: boolean;
  maxDoubleUps?: number;
  /** Minimum adverse price move % required before doubling up (default 0.05%). */
  doubleUpMinMovePct?: number;
}

export interface CustomBotPackage {
  schema?: string;
  name: string;
  description?: string;
  mode: "normal" | "binary";
  symbol?: string;
  level?: BotLevel;
  timeframe?: BotTimeframe;
  strategy?: BotStrategy;
  plan?: BotPlan;
  binaryAmount?: number;
  binaryExpiryMs?: number;
  lotSize?: number;
  tpPct?: number;
  slPct?: number;
  maxHoldMs?: number;
  cooldownMs?: number;
  logic?: RuleLogic;
  rules?: CustomRule[];
  management?: BotManagement;
}

const VALID_TIMEFRAMES: BotTimeframe[] = ["1m", "5m", "15m", "1h", "4h"];
const VALID_LEVELS: BotLevel[] = ["scalp", "intraday", "swing"];
const VALID_STRATEGIES: BotStrategy[] = ["ema_rsi", "ema_macd_rsi", "bb_rsi_atr"];
const VALID_PLANS: BotPlan[] = ["conservative", "balanced", "aggressive"];

function calcEma(values: number[], period: number): number[] {
  const k = 2 / (Math.max(1, period) + 1);
  const out: number[] = [];
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i += 1) {
    const v = values[i] ?? prev;
    prev = i === 0 ? v : v * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function calcRsi(closes: number[], period: number): number[] {
  const p = Math.max(2, Math.round(period));
  const out: number[] = new Array(closes.length).fill(50);
  if (closes.length <= p) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= p; i += 1) {
    const diff = (closes[i] ?? 0) - (closes[i - 1] ?? 0);
    if (diff >= 0) gain += diff;
    else loss -= diff;
  }
  let avgGain = gain / p;
  let avgLoss = loss / p;
  out[p] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = p + 1; i < closes.length; i += 1) {
    const diff = (closes[i] ?? 0) - (closes[i - 1] ?? 0);
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (p - 1) + g) / p;
    avgLoss = (avgLoss * (p - 1) + l) / p;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function calcBollinger(closes: number[], period: number, stdMult: number) {
  const p = Math.max(2, Math.round(period));
  const slice = closes.slice(-p);
  if (slice.length < p) return null;
  const mean = slice.reduce((a, b) => a + b, 0) / p;
  const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / p;
  const std = Math.sqrt(variance);
  return {
    middle: mean,
    upper: mean + stdMult * std,
    lower: mean - stdMult * std,
  };
}

function evalSingleRule(
  rule: CustomRule,
  closes: number[],
): { side: "BUY" | "SELL" | null; reasonAr: string; reasonEn: string } {
  const lastIdx = closes.length - 1;
  const prevIdx = closes.length - 2;
  const lastClose = closes[lastIdx] ?? 0;

  if (rule.type === "ema_cross") {
    const fast = calcEma(closes, rule.fast);
    const slow = calcEma(closes, rule.slow);
    const crossedUp = fast[prevIdx]! <= slow[prevIdx]! && fast[lastIdx]! > slow[lastIdx]!;
    const crossedDown = fast[prevIdx]! >= slow[prevIdx]! && fast[lastIdx]! < slow[lastIdx]!;
    if (crossedUp) {
      return {
        side: "BUY",
        reasonAr: `تقاطع EMA ${rule.fast}/${rule.slow} صاعد`,
        reasonEn: `EMA ${rule.fast}/${rule.slow} cross up`,
      };
    }
    if (crossedDown) {
      return {
        side: "SELL",
        reasonAr: `تقاطع EMA ${rule.fast}/${rule.slow} هابط`,
        reasonEn: `EMA ${rule.fast}/${rule.slow} cross down`,
      };
    }
    return { side: null, reasonAr: "", reasonEn: "" };
  }

  if (rule.type === "ema_trend") {
    const fast = calcEma(closes, rule.fast);
    const slow = calcEma(closes, rule.slow);
    if (fast[lastIdx]! > slow[lastIdx]!) {
      return {
        side: "BUY",
        reasonAr: `اتجاه EMA ${rule.fast} > ${rule.slow}`,
        reasonEn: `EMA ${rule.fast} > ${rule.slow}`,
      };
    }
    if (fast[lastIdx]! < slow[lastIdx]!) {
      return {
        side: "SELL",
        reasonAr: `اتجاه EMA ${rule.fast} < ${rule.slow}`,
        reasonEn: `EMA ${rule.fast} < ${rule.slow}`,
      };
    }
    return { side: null, reasonAr: "", reasonEn: "" };
  }

  if (rule.type === "rsi_threshold") {
    const rsi = calcRsi(closes, rule.period);
    const val = rsi[lastIdx] ?? 50;
    if (val <= rule.buyBelow) {
      return {
        side: "BUY",
        reasonAr: `RSI(${rule.period})=${val.toFixed(1)} ≤ ${rule.buyBelow}`,
        reasonEn: `RSI(${rule.period})=${val.toFixed(1)} <= ${rule.buyBelow}`,
      };
    }
    if (val >= rule.sellAbove) {
      return {
        side: "SELL",
        reasonAr: `RSI(${rule.period})=${val.toFixed(1)} ≥ ${rule.sellAbove}`,
        reasonEn: `RSI(${rule.period})=${val.toFixed(1)} >= ${rule.sellAbove}`,
      };
    }
    return { side: null, reasonAr: "", reasonEn: "" };
  }

  if (rule.type === "macd_cross") {
    const f = rule.fast ?? 12;
    const s = rule.slow ?? 26;
    const sig = rule.signal ?? 9;
    const emaFast = calcEma(closes, f);
    const emaSlow = calcEma(closes, s);
    const macd = emaFast.map((v, i) => v - (emaSlow[i] ?? 0));
    const signalLine = calcEma(macd, sig);
    const histPrev = (macd[prevIdx] ?? 0) - (signalLine[prevIdx] ?? 0);
    const histNow = (macd[lastIdx] ?? 0) - (signalLine[lastIdx] ?? 0);
    if (histPrev <= 0 && histNow > 0) {
      return {
        side: "BUY",
        reasonAr: `MACD(${f},${s},${sig}) تقاطع صاعد`,
        reasonEn: `MACD(${f},${s},${sig}) cross up`,
      };
    }
    if (histPrev >= 0 && histNow < 0) {
      return {
        side: "SELL",
        reasonAr: `MACD(${f},${s},${sig}) تقاطع هابط`,
        reasonEn: `MACD(${f},${s},${sig}) cross down`,
      };
    }
    return { side: null, reasonAr: "", reasonEn: "" };
  }

  if (rule.type === "bb_bounce") {
    const bb = calcBollinger(closes, rule.period, rule.stdDev);
    if (!bb) return { side: null, reasonAr: "", reasonEn: "" };
    if (lastClose <= bb.lower) {
      return {
        side: "BUY",
        reasonAr: `ارتداد من بولينجر السفلي`,
        reasonEn: `Bollinger lower bounce`,
      };
    }
    if (lastClose >= bb.upper) {
      return {
        side: "SELL",
        reasonAr: `ارتداد من بولينجر العلوي`,
        reasonEn: `Bollinger upper bounce`,
      };
    }
    return { side: null, reasonAr: "", reasonEn: "" };
  }

  if (rule.type === "bb_breakout") {
    const bb = calcBollinger(closes, rule.period, rule.stdDev);
    if (!bb) return { side: null, reasonAr: "", reasonEn: "" };
    if (lastClose > bb.upper) {
      return {
        side: "BUY",
        reasonAr: `اختراق بولينجر العلوي`,
        reasonEn: `Bollinger upper breakout`,
      };
    }
    if (lastClose < bb.lower) {
      return {
        side: "SELL",
        reasonAr: `كسر بولينجر السفلي`,
        reasonEn: `Bollinger lower breakdown`,
      };
    }
    return { side: null, reasonAr: "", reasonEn: "" };
  }

  return { side: null, reasonAr: "", reasonEn: "" };
}

export function evaluateCustomRules(
  rules: CustomRule[],
  logic: RuleLogic,
  candles: Candle[],
): { side: "BUY" | "SELL"; reasonAr: string; reasonEn: string } | null {
  if (candles.length < 30 || rules.length === 0) return null;
  const closes = candles.map((c) => c.close);
  const results = rules.map((r) => evalSingleRule(r, closes));

  if (logic === "ANY") {
    const hit = results.find((r) => r.side !== null);
    if (!hit || !hit.side) return null;
    return { side: hit.side, reasonAr: hit.reasonAr, reasonEn: hit.reasonEn };
  }

  // ALL logic: every rule must agree on the same side
  const firstSide = results[0]?.side ?? null;
  if (!firstSide) return null;
  if (results.every((r) => r.side === firstSide)) {
    return {
      side: firstSide,
      reasonAr: results.map((r) => r.reasonAr).join(" + "),
      reasonEn: results.map((r) => r.reasonEn).join(" + "),
    };
  }
  return null;
}

function validateRule(raw: unknown): CustomRule {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid rule object");
  }
  const r = raw as Record<string, unknown>;
  const num = (v: unknown, def: number, min: number, max: number) => {
    if (typeof v !== "number" || !Number.isFinite(v)) return def;
    return Math.max(min, Math.min(max, v));
  };

  switch (r.type) {
    case "ema_cross":
      return {
        type: "ema_cross",
        fast: Math.round(num(r.fast, 9, 2, 100)),
        slow: Math.round(num(r.slow, 21, 3, 250)),
      };
    case "ema_trend":
      return {
        type: "ema_trend",
        fast: Math.round(num(r.fast, 9, 2, 100)),
        slow: Math.round(num(r.slow, 21, 3, 250)),
      };
    case "rsi_threshold":
      return {
        type: "rsi_threshold",
        period: Math.round(num(r.period, 14, 2, 100)),
        buyBelow: num(r.buyBelow, 35, 1, 99),
        sellAbove: num(r.sellAbove, 65, 1, 99),
      };
    case "macd_cross":
      return {
        type: "macd_cross",
        fast: Math.round(num(r.fast, 12, 2, 100)),
        slow: Math.round(num(r.slow, 26, 3, 200)),
        signal: Math.round(num(r.signal, 9, 2, 100)),
      };
    case "bb_bounce":
      return {
        type: "bb_bounce",
        period: Math.round(num(r.period, 20, 5, 100)),
        stdDev: num(r.stdDev, 2, 0.5, 5),
      };
    case "bb_breakout":
      return {
        type: "bb_breakout",
        period: Math.round(num(r.period, 20, 5, 100)),
        stdDev: num(r.stdDev, 2, 0.5, 5),
      };
    default:
      throw new Error(`Unsupported rule type: ${String(r.type)}`);
  }
}

export function parseAndValidateBotJson(
  rawText: string,
  fallbackSymbol: string,
): BotInstance[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Invalid JSON syntax");
  }

  const list = Array.isArray(parsed) ? parsed : [parsed];
  if (list.length === 0) {
    throw new Error("JSON contains no bots");
  }

  return list.map((item, idx) => {
    if (!item || typeof item !== "object") {
      throw new Error(`Bot #${idx + 1} is not a valid object`);
    }
    const obj = item as Partial<CustomBotPackage>;
    const name = typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : `Bot ${idx + 1}`;
    const description = typeof obj.description === "string" ? obj.description.trim() : undefined;
    const mode: "normal" | "binary" = obj.mode === "normal" ? "normal" : "binary";
    const timeframe: BotTimeframe =
      obj.timeframe && VALID_TIMEFRAMES.includes(obj.timeframe) ? obj.timeframe : "1m";
    const level: BotLevel = obj.level && VALID_LEVELS.includes(obj.level) ? obj.level : "scalp";
    const strategy: BotStrategy =
      obj.strategy && VALID_STRATEGIES.includes(obj.strategy) ? obj.strategy : "ema_rsi";
    const plan: BotPlan = obj.plan && VALID_PLANS.includes(obj.plan) ? obj.plan : "balanced";
    const symbol =
      typeof obj.symbol === "string" && obj.symbol.trim() && obj.symbol.trim().toUpperCase() !== "ANY"
        ? obj.symbol.trim().toUpperCase()
        : fallbackSymbol;
    const logic: RuleLogic = obj.logic === "ANY" ? "ANY" : "ALL";
    const customRules = Array.isArray(obj.rules) && obj.rules.length > 0
      ? obj.rules.map(validateRule)
      : undefined;

    const binaryAmount =
      typeof obj.binaryAmount === "number" && Number.isFinite(obj.binaryAmount) && obj.binaryAmount >= 1
        ? Math.round(obj.binaryAmount * 100) / 100
        : 50;
    const binaryExpiryMs =
      typeof obj.binaryExpiryMs === "number" && Number.isFinite(obj.binaryExpiryMs) && obj.binaryExpiryMs >= 5_000
        ? Math.round(obj.binaryExpiryMs)
        : 60_000;
    const lotSize =
      typeof obj.lotSize === "number" && Number.isFinite(obj.lotSize) && obj.lotSize > 0
        ? obj.lotSize
        : 0.1;
    const tpPct =
      typeof obj.tpPct === "number" && Number.isFinite(obj.tpPct) && obj.tpPct > 0
        ? obj.tpPct
        : 0.5;
    const slPct =
      typeof obj.slPct === "number" && Number.isFinite(obj.slPct) && obj.slPct > 0
        ? obj.slPct
        : 0.25;
    const maxHoldMs =
      typeof obj.maxHoldMs === "number" && Number.isFinite(obj.maxHoldMs) && obj.maxHoldMs >= 60_000
        ? obj.maxHoldMs
        : 30 * 60_000;
    const cooldownMs =
      typeof obj.cooldownMs === "number" && Number.isFinite(obj.cooldownMs) && obj.cooldownMs >= 5_000
        ? obj.cooldownMs
        : 60_000;

    const rawMgmt = obj.management && typeof obj.management === "object" ? obj.management : undefined;
    const management: BotManagement | undefined = rawMgmt
      ? {
          earlyCashOutProfitPct:
            typeof rawMgmt.earlyCashOutProfitPct === "number" &&
            Number.isFinite(rawMgmt.earlyCashOutProfitPct) &&
            rawMgmt.earlyCashOutProfitPct > 0
              ? Math.min(100, rawMgmt.earlyCashOutProfitPct)
              : undefined,
          rolloverOnLoss: Boolean(rawMgmt.rolloverOnLoss),
          maxRollovers:
            typeof rawMgmt.maxRollovers === "number" && Number.isFinite(rawMgmt.maxRollovers)
              ? Math.max(0, Math.min(5, Math.round(rawMgmt.maxRollovers)))
              : 2,
          rolloverWindowSec:
            typeof rawMgmt.rolloverWindowSec === "number" && Number.isFinite(rawMgmt.rolloverWindowSec)
              ? Math.max(16, Math.min(120, Math.round(rawMgmt.rolloverWindowSec)))
              : 25,
          doubleUpOnLoss: Boolean(rawMgmt.doubleUpOnLoss),
          maxDoubleUps:
            typeof rawMgmt.maxDoubleUps === "number" && Number.isFinite(rawMgmt.maxDoubleUps)
              ? Math.max(0, Math.min(3, Math.round(rawMgmt.maxDoubleUps)))
              : 1,
          doubleUpMinMovePct:
            typeof rawMgmt.doubleUpMinMovePct === "number" && Number.isFinite(rawMgmt.doubleUpMinMovePct)
              ? Math.max(0.01, Math.min(5, rawMgmt.doubleUpMinMovePct))
              : 0.05,
        }
      : undefined;

    return {
      id: `bot_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      description,
      symbol,
      level,
      timeframe,
      strategy,
      plan,
      mode,
      binaryAmount,
      binaryExpiryMs,
      lotSize,
      tpPct,
      slPct,
      maxHoldMs,
      cooldownMs,
      customLogic: logic,
      customRules,
      management,
      enabled: false, // imported paused so user can verify symbol & amount first
      createdAt: Date.now(),
      lastSignalAt: 0,
      tradesCount: 0,
    };
  });
}

export function exportBotToJson(bot: BotInstance): string {
  const pkg: CustomBotPackage = {
    schema: "trendbook-bot-v1",
    name: bot.name ?? `${bot.symbol} Bot`,
    description: bot.description,
    mode: bot.mode ?? "normal",
    symbol: bot.symbol,
    level: bot.level,
    timeframe: bot.timeframe,
    strategy: bot.strategy,
    plan: bot.plan,
    binaryAmount: bot.binaryAmount,
    binaryExpiryMs: bot.binaryExpiryMs,
    lotSize: bot.lotSize,
    tpPct: bot.tpPct,
    slPct: bot.slPct,
    maxHoldMs: bot.maxHoldMs,
    cooldownMs: bot.cooldownMs,
    logic: bot.customLogic ?? "ALL",
    rules: bot.customRules,
    management: bot.management,
  };
  return JSON.stringify(pkg, null, 2);
}
