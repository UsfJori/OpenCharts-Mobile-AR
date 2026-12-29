import { safeStorage } from "../../lib/safe-storage.ts";
import { getAccount, getLastPrice, setBalance } from "./engine.ts";

export type TradingMode = "normal" | "binary";
export type BinaryDirection = "UP" | "DOWN";
export type BinaryCloseStatus = "WIN" | "LOSS" | "TIE" | "CASHED_OUT";

export const BINARY_PAYOUT_DEFAULT = 0.8; // 80%
export const BINARY_SELL_LOCK_MS = 15_000; // Last 15 seconds lock early sell

export const BINARY_EXPIRIES: Array<{ label: string; ms: number }> = [
  { label: "5s", ms: 5_000 },
  { label: "10s", ms: 10_000 },
  { label: "15s", ms: 15_000 },
  { label: "30s", ms: 30_000 },
  { label: "1m", ms: 60_000 },
  { label: "3m", ms: 180_000 },
  { label: "5m", ms: 300_000 },
  { label: "15m", ms: 900_000 },
  { label: "30m", ms: 1_800_000 },
  { label: "1h", ms: 3_600_000 },
  { label: "4h", ms: 14_400_000 },
  { label: "10h", ms: 36_000_000 },
];

export const BINARY_AMOUNT_STEPS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500];

export interface BinaryTrade {
  id: string;
  symbol: string;
  direction: BinaryDirection;
  amount: number;
  baseAmount?: number; // original entry amount added on each rollover
  payoutRate: number; // e.g. 0.8 = 80%
  entryPrice: number;
  openedAt: number; // ms
  expiresAt: number; // ms
  durationMs: number;
  baseDurationMs?: number; // original duration added on each rollover
  source: "MANUAL" | "BOT";
  botId?: string;
  rolledOverCount: number;
}

export interface BinaryClosedTrade extends BinaryTrade {
  exitPrice: number;
  closedAt: number;
  status: BinaryCloseStatus;
  returnAmount: number; // total returned to balance
  profit: number; // returnAmount - amount
}

export interface CashOutQuote {
  allowed: boolean;
  value: number;
  remainingMs: number;
  isWinning: boolean;
  isTie: boolean;
  lockedByTime: boolean;
}

interface PersistedBinaryState {
  mode: TradingMode;
  payoutRate: number;
  open: BinaryTrade[];
  closed: BinaryClosedTrade[];
}

const STORAGE_KEY = "opencharts_binary_state_v1";

function money(n: number): number {
  return Math.round(n * 100) / 100;
}

let state: PersistedBinaryState = {
  mode: "normal",
  payoutRate: BINARY_PAYOUT_DEFAULT,
  open: [],
  closed: [],
};

const listeners = new Set<() => void>();

function emit(): void {
  for (const cb of listeners) {
    try {
      cb();
    } catch {
      // ignore subscriber errors
    }
  }
}

function persist(): void {
  try {
    safeStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        mode: state.mode,
        payoutRate: state.payoutRate,
        open: state.open,
        closed: state.closed.slice(0, 200),
      }),
    );
  } catch {
    // ignore storage errors
  }
  emit();
}

function hydrate(): void {
  try {
    const raw = safeStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<PersistedBinaryState>;
    if (parsed.mode === "binary" || parsed.mode === "normal") {
      state.mode = parsed.mode;
    }
    if (
      typeof parsed.payoutRate === "number" &&
      Number.isFinite(parsed.payoutRate) &&
      parsed.payoutRate > 0 &&
      parsed.payoutRate <= 2
    ) {
      state.payoutRate = parsed.payoutRate;
    }
    if (Array.isArray(parsed.open)) {
      state.open = parsed.open;
    }
    if (Array.isArray(parsed.closed)) {
      state.closed = parsed.closed;
    }
  } catch {
    // ignore malformed storage
  }
}

hydrate();

export function subscribeBinary(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getTradingMode(): TradingMode {
  return state.mode;
}

export function setTradingMode(mode: TradingMode): void {
  if (state.mode === mode) return;
  state.mode = mode;
  persist();
}

export function getBinaryPayoutRate(): number {
  return state.payoutRate;
}

export function setBinaryPayoutRate(rate: number): number {
  const clamped = Math.max(0.1, Math.min(1.5, money(rate)));
  state.payoutRate = clamped;
  persist();
  return clamped;
}

export function getBinaryOpenTrades(): BinaryTrade[] {
  return state.open.map((t) => ({ ...t }));
}

export function getBinaryClosedTrades(): BinaryClosedTrade[] {
  return state.closed.map((t) => ({ ...t }));
}

export function formatDurationLabel(ms: number): string {
  const found = BINARY_EXPIRIES.find((e) => e.ms === ms);
  if (found) return found.label;
  if (ms >= 3_600_000) return `${Math.round(ms / 3_600_000)}h`;
  if (ms >= 60_000) return `${Math.round(ms / 60_000)}m`;
  return `${Math.round(ms / 1000)}s`;
}

export function openBinaryTrade(params: {
  symbol: string;
  direction: BinaryDirection;
  amount: number;
  durationMs: number;
  entryPrice?: number;
  payoutRate?: number;
  source?: "MANUAL" | "BOT";
  botId?: string;
}): BinaryTrade {
  const amount = money(params.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Invalid trade amount");
  }
  const acct = getAccount();
  if (acct.balance < amount) {
    throw new Error("Insufficient balance");
  }
  const price =
    params.entryPrice && params.entryPrice > 0
      ? params.entryPrice
      : getLastPrice(params.symbol);
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`No live price for ${params.symbol} yet`);
  }

  const now = Date.now();
  const durationMs = Math.max(60_000, params.durationMs);
  const trade: BinaryTrade = {
    id: `bin_${now}_${Math.random().toString(36).slice(2, 6)}`,
    symbol: params.symbol,
    direction: params.direction,
    amount,
    baseAmount: amount,
    payoutRate: params.payoutRate ?? state.payoutRate,
    entryPrice: price,
    openedAt: now,
    expiresAt: now + durationMs,
    durationMs,
    baseDurationMs: durationMs,
    source: params.source ?? "MANUAL",
    botId: params.botId,
    rolledOverCount: 0,
  };

  setBalance(money(acct.balance - amount));
  state.open = [trade, ...state.open];
  persist();
  return { ...trade };
}

export function calculateCashOutValue(
  trade: BinaryTrade,
  currentPrice: number,
  now = Date.now(),
): CashOutQuote {
  const remainingMs = Math.max(0, trade.expiresAt - now);
  const lockedByTime = remainingMs <= BINARY_SELL_LOCK_MS;
  const price = currentPrice > 0 ? currentPrice : trade.entryPrice;

  const isTie = Math.abs(price - trade.entryPrice) <= trade.entryPrice * 1e-8;
  const isWinning =
    !isTie &&
    (trade.direction === "UP" ? price > trade.entryPrice : price < trade.entryPrice);

  const elapsed = Math.max(0, Math.min(1, (now - trade.openedAt) / Math.max(1, trade.durationMs)));
  const movePct = Math.abs(price - trade.entryPrice) / Math.max(1e-9, trade.entryPrice);
  const strength = Math.min(1, movePct / 0.0025); // saturates around 0.25% move

  let value: number;
  if (isTie) {
    // Near flat: slight fee/decay
    value = trade.amount * (0.94 - 0.1 * elapsed);
  } else if (isWinning) {
    // Offers part of expected payout, rising as expiry nears and move strengthens
    const progressFactor = 0.25 + 0.63 * (0.5 * elapsed + 0.5 * strength);
    value = trade.amount * (1 + trade.payoutRate * progressFactor);
  } else {
    // Losing: salvage value falls as time runs out and price moves further against
    const salvage = 0.55 * (1 - elapsed) * (1 - 0.55 * strength);
    value = trade.amount * Math.max(0.05, salvage);
  }

  return {
    allowed: !lockedByTime && remainingMs > 0,
    value: money(Math.max(0, value)),
    remainingMs,
    isWinning,
    isTie,
    lockedByTime,
  };
}

export function sellBinaryTradeEarly(
  tradeId: string,
  currentPrice: number,
): BinaryClosedTrade {
  const idx = state.open.findIndex((t) => t.id === tradeId);
  if (idx === -1) {
    throw new Error("Trade not found");
  }
  const trade = state.open[idx]!;
  const now = Date.now();
  const quote = calculateCashOutValue(trade, currentPrice, now);
  if (!quote.allowed) {
    throw new Error("Early sell is locked in the last 15 seconds");
  }

  const acct = getAccount();
  setBalance(money(acct.balance + quote.value));

  const closed: BinaryClosedTrade = {
    ...trade,
    exitPrice: currentPrice > 0 ? currentPrice : trade.entryPrice,
    closedAt: now,
    status: "CASHED_OUT",
    returnAmount: quote.value,
    profit: money(quote.value - trade.amount),
  };

  state.open = state.open.filter((t) => t.id !== tradeId);
  state.closed = [closed, ...state.closed].slice(0, 200);
  persist();
  return closed;
}

export function rolloverBinaryTrade(tradeId: string, extraMs?: number): BinaryTrade {
  const idx = state.open.findIndex((t) => t.id === tradeId);
  if (idx === -1) {
    throw new Error("Trade not found");
  }
  const trade = state.open[idx]!;
  if (Date.now() >= trade.expiresAt) {
    throw new Error("Trade already expired");
  }
  const addAmount = money(trade.baseAmount ?? trade.amount);
  const addDurationMs =
    extraMs && extraMs > 0 ? extraMs : (trade.baseDurationMs ?? trade.durationMs);

  const acct = getAccount();
  if (acct.balance < addAmount) {
    throw new Error(`Insufficient balance (need $${addAmount.toFixed(2)})`);
  }

  setBalance(money(acct.balance - addAmount));

  const updated: BinaryTrade = {
    ...trade,
    baseAmount: addAmount,
    baseDurationMs: trade.baseDurationMs ?? trade.durationMs,
    amount: money(trade.amount + addAmount),
    expiresAt: trade.expiresAt + addDurationMs,
    durationMs: trade.durationMs + addDurationMs,
    rolledOverCount: trade.rolledOverCount + 1,
  };
  state.open = state.open.map((t) => (t.id === tradeId ? updated : t));
  persist();
  return { ...updated };
}

export function doubleUpBinaryTrade(
  tradeId: string,
  currentPrice?: number,
): BinaryTrade {
  const trade = state.open.find((t) => t.id === tradeId);
  if (!trade) {
    throw new Error("Trade not found");
  }
  const baseAmt = trade.baseAmount ?? trade.amount;
  const baseDur = trade.baseDurationMs ?? trade.durationMs;
  const rem = trade.expiresAt - Date.now();
  return openBinaryTrade({
    symbol: trade.symbol,
    direction: trade.direction,
    amount: baseAmt,
    durationMs: Math.max(5_000, rem > 5_000 && rem < baseDur ? rem : baseDur),
    entryPrice: currentPrice,
    payoutRate: trade.payoutRate,
    source: "MANUAL",
  });
}

export function settleExpiredBinaryTrades(
  getPrice: (symbol: string) => number,
): BinaryClosedTrade[] {
  const now = Date.now();
  const expired = state.open.filter((t) => now >= t.expiresAt);
  if (expired.length === 0) return [];

  const acct = getAccount();
  let balance = acct.balance;
  const newlyClosed: BinaryClosedTrade[] = [];

  for (const trade of expired) {
    const rawPrice = getPrice(trade.symbol) || getLastPrice(trade.symbol);
    const exitPrice = rawPrice > 0 ? rawPrice : trade.entryPrice;
    const isTie = Math.abs(exitPrice - trade.entryPrice) <= trade.entryPrice * 1e-8;
    const isWin =
      !isTie &&
      (trade.direction === "UP" ? exitPrice > trade.entryPrice : exitPrice < trade.entryPrice);

    let status: BinaryCloseStatus;
    let returnAmount: number;
    if (isTie) {
      status = "TIE";
      returnAmount = trade.amount;
    } else if (isWin) {
      status = "WIN";
      returnAmount = money(trade.amount * (1 + trade.payoutRate));
    } else {
      status = "LOSS";
      returnAmount = 0;
    }

    balance = money(balance + returnAmount);
    newlyClosed.push({
      ...trade,
      exitPrice,
      closedAt: now,
      status,
      returnAmount,
      profit: money(returnAmount - trade.amount),
    });
  }

  setBalance(balance);
  const expiredIds = new Set(expired.map((t) => t.id));
  state.open = state.open.filter((t) => !expiredIds.has(t.id));
  state.closed = [...newlyClosed.reverse(), ...state.closed].slice(0, 200);
  persist();
  return newlyClosed;
}

export function getBinaryStats() {
  let wins = 0;
  let losses = 0;
  let ties = 0;
  let cashedOut = 0;
  let netProfit = 0;
  let best = 0;
  let worst = 0;

  for (const c of state.closed) {
    netProfit += c.profit;
    if (c.status === "WIN") wins += 1;
    else if (c.status === "LOSS") losses += 1;
    else if (c.status === "TIE") ties += 1;
    else if (c.status === "CASHED_OUT") cashedOut += 1;
    if (c.profit > best) best = c.profit;
    if (c.profit < worst) worst = c.profit;
  }
  const settledCount = wins + losses;
  const winRate = settledCount > 0 ? (wins / settledCount) * 100 : 0;

  return {
    total: state.closed.length,
    wins,
    losses,
    ties,
    cashedOut,
    netProfit: money(netProfit),
    winRate,
    best: money(best),
    worst: money(worst),
  };
}
