import { useCallback, useEffect, useRef, useState } from "react";
import type { Candle, Position } from "../../services/schemas.ts";
import { FOREX_METAL_MAP, fetchTwelveDataCandles } from "../../services/twelveData.ts";
import {
  calculateCashOutValue,
  doubleUpBinaryTrade,
  formatDurationLabel,
  getBinaryOpenTrades,
  openBinaryTrade,
  rolloverBinaryTrade,
  sellBinaryTradeEarly,
} from "../../services/demo/binaryEngine.ts";
import { getLastPrice } from "../../services/demo/engine.ts";
import {
  type BotInstance,
  type BotLogEntry,
  defaultBinaryExpiryForLevel,
  evaluateBotSignal,
  loadBotLogs,
  loadBots,
  saveBotLogs,
  saveBots,
} from "./engine.ts";

const BINANCE_REST = "https://api.binance.com/api/v3";
const candleCache = new Map<string, { at: number; candles: Candle[] }>();

async function fetchCandlesForBot(symbol: string, timeframe: string): Promise<Candle[]> {
  const key = `${symbol}:${timeframe}`;
  const cached = candleCache.get(key);
  if (cached && Date.now() - cached.at < 8_000) {
    return cached.candles;
  }
  if (FOREX_METAL_MAP.has(symbol)) {
    const candles = await fetchTwelveDataCandles(symbol, timeframe, 80);
    if (candles.length > 0) candleCache.set(key, { at: Date.now(), candles });
    return candles;
  }
  const pair = symbol.endsWith("USD") ? `${symbol.slice(0, -3)}USDT` : symbol;
  const url = `${BINANCE_REST}/klines?symbol=${pair}&interval=${timeframe}&limit=80`;
  const res = await fetch(url);
  if (!res.ok) return cached?.candles ?? [];
  const rows = (await res.json()) as Array<[number, string, string, string, string, string]>;
  if (!Array.isArray(rows)) return cached?.candles ?? [];
  const candles = rows
    .map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
    }))
    .filter((c) => Number.isFinite(c.close));
  if (candles.length > 0) candleCache.set(key, { at: Date.now(), candles });
  return candles;
}

export function useTradingBotRunner(params: {
  accountId: string | null;
  positions: Position[];
  onPlaceOrder: (order: {
    accountId: string;
    symbol: string;
    side: "BUY" | "SELL";
    type: "MARKET";
    quantity: number;
    stopLoss?: number;
    takeProfit?: number;
  }) => Promise<unknown>;
  onClosePosition: (positionId: string) => void;
}) {
  const [bots, setBots] = useState<BotInstance[]>(() => loadBots());
  const [logs, setLogs] = useState<BotLogEntry[]>(() => loadBotLogs());

  const botsRef = useRef(bots);
  botsRef.current = bots;
  const positionsRef = useRef(params.positions);
  positionsRef.current = params.positions;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const doubleUpCountsRef = useRef<Map<string, number>>(new Map());

  const updateBots = useCallback((updater: (prev: BotInstance[]) => BotInstance[]) => {
    setBots((prev) => {
      const next = updater(prev);
      saveBots(next);
      return next;
    });
  }, []);

  const pushLog = useCallback((entry: Omit<BotLogEntry, "id" | "time">) => {
    setLogs((prev) => {
      const next: BotLogEntry[] = [
        {
          ...entry,
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          time: Date.now(),
        },
        ...prev,
      ].slice(0, 60);
      saveBotLogs(next);
      return next;
    });
  }, []);

  const addBot = useCallback(
    (bot: BotInstance) => {
      updateBots((prev) => [bot, ...prev]);
      const isBinary = bot.mode === "binary";
      const expiryLabel = isBinary
        ? formatDurationLabel(bot.binaryExpiryMs ?? defaultBinaryExpiryForLevel(bot.level))
        : "";
      pushLog({
        botId: bot.id,
        symbol: bot.symbol,
        action: "INFO",
        messageAr: isBinary
          ? `تم تفعيل بوت بيناري (${expiryLabel}) بمبلغ $${bot.binaryAmount ?? 50}`
          : `تم تفعيل بوت ${bot.timeframe} بحجم ${bot.lotSize}`,
        messageEn: isBinary
          ? `Activated Binary bot (${expiryLabel}) stake $${bot.binaryAmount ?? 50}`
          : `Activated ${bot.timeframe} bot (${bot.lotSize} lot)`,
      });
    },
    [updateBots, pushLog],
  );

  const toggleBot = useCallback(
    (botId: string) => {
      updateBots((prev) =>
        prev.map((b) => (b.id === botId ? { ...b, enabled: !b.enabled } : b)),
      );
    },
    [updateBots],
  );

  const updateBot = useCallback(
    (botId: string, patch: Partial<BotInstance>) => {
      updateBots((prev) =>
        prev.map((b) => (b.id === botId ? { ...b, ...patch } : b)),
      );
    },
    [updateBots],
  );

  const deleteBot = useCallback(
    (botId: string) => {
      updateBots((prev) => prev.filter((b) => b.id !== botId));
    },
    [updateBots],
  );

  useEffect(() => {
    const tick = async () => {
      const { accountId, onPlaceOrder, onClosePosition } = paramsRef.current;
      if (!accountId) return;
      const activeBots = botsRef.current.filter((b) => b.enabled);
      if (activeBots.length === 0) return;

      const now = Date.now();
      for (const bot of activeBots) {
        try {
          if (bot.mode === "binary") {
            const openBinaryForSymbol = getBinaryOpenTrades().filter(
              (t) => t.symbol === bot.symbol,
            );
            const mgmt = bot.management;
            if (mgmt && openBinaryForSymbol.length > 0) {
              for (const t of openBinaryForSymbol) {
                if (t.botId !== bot.id) continue;
                const livePrice = getLastPrice(bot.symbol) || t.entryPrice;
                const quote = calculateCashOutValue(t, livePrice, now);

                // 1) Early Cash Out on target profit
                if (
                  mgmt.earlyCashOutProfitPct &&
                  mgmt.earlyCashOutProfitPct > 0 &&
                  quote.allowed &&
                  quote.value >= t.amount * (1 + mgmt.earlyCashOutProfitPct / 100)
                ) {
                  try {
                    const closed = sellBinaryTradeEarly(t.id, livePrice);
                    pushLog({
                      botId: bot.id,
                      symbol: bot.symbol,
                      action: "CLOSE",
                      messageAr: `[مناورة بيع مبكر] خروج بمكسب +$${closed.profit.toFixed(2)} (${mgmt.earlyCashOutProfitPct}%+)`,
                      messageEn: `[Early Cash Out] Secured +$${closed.profit.toFixed(2)} (${mgmt.earlyCashOutProfitPct}%+)`,
                    });
                    continue;
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : "Cash-out failed";
                    pushLog({
                      botId: bot.id,
                      symbol: bot.symbol,
                      action: "INFO",
                      messageAr: `تعذر البيع المبكر: ${msg}`,
                      messageEn: `Early sell failed: ${msg}`,
                    });
                  }
                }

                // 2) Rollover on loss near expiry
                const maxRollovers = mgmt.maxRollovers ?? 2;
                const rolloverWindowMs = Math.max(16, mgmt.rolloverWindowSec ?? 25) * 1000;
                if (
                  mgmt.rolloverOnLoss &&
                  t.rolledOverCount < maxRollovers &&
                  !quote.isWinning &&
                  !quote.isTie &&
                  quote.remainingMs > 15_000 &&
                  quote.remainingMs <= rolloverWindowMs
                ) {
                  try {
                    const updated = rolloverBinaryTrade(t.id);
                    pushLog({
                      botId: bot.id,
                      symbol: bot.symbol,
                      action: "INFO",
                      messageAr: `[مناورة تمديد #${updated.rolledOverCount}] مدّ الصفقة لتعويض الانعكاس (+$${t.baseAmount})`,
                      messageEn: `[Rollover #${updated.rolledOverCount}] Extended trade to recover (+$${t.baseAmount})`,
                    });
                    continue;
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : "Rollover failed";
                    pushLog({
                      botId: bot.id,
                      symbol: bot.symbol,
                      action: "INFO",
                      messageAr: `تعذر التمديد التلقائي: ${msg}`,
                      messageEn: `Auto rollover failed: ${msg}`,
                    });
                  }
                }

                // 3) Double Up on loss after adverse move
                const usedDoubleUps = doubleUpCountsRef.current.get(t.id) ?? 0;
                const maxDoubleUps = mgmt.maxDoubleUps ?? 1;
                const minMovePct = mgmt.doubleUpMinMovePct ?? 0.05;
                const movePct =
                  (Math.abs(livePrice - t.entryPrice) / Math.max(1e-9, t.entryPrice)) * 100;
                if (
                  mgmt.doubleUpOnLoss &&
                  usedDoubleUps < maxDoubleUps &&
                  !quote.isWinning &&
                  !quote.isTie &&
                  quote.remainingMs > 20_000 &&
                  movePct >= minMovePct
                ) {
                  try {
                    doubleUpBinaryTrade(t.id, livePrice);
                    doubleUpCountsRef.current.set(t.id, usedDoubleUps + 1);
                    pushLog({
                      botId: bot.id,
                      symbol: bot.symbol,
                      action: t.direction === "UP" ? "BUY" : "SELL",
                      messageAr: `[مناورة تعزيز #${usedDoubleUps + 1}] فتح تعزيز عند انعكاس ${movePct.toFixed(2)}% ($${t.baseAmount})`,
                      messageEn: `[Double Up #${usedDoubleUps + 1}] Entered on ${movePct.toFixed(2)}% pullback ($${t.baseAmount})`,
                    });
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : "Double up failed";
                    pushLog({
                      botId: bot.id,
                      symbol: bot.symbol,
                      action: "INFO",
                      messageAr: `تعذر التعزيز التلقائي: ${msg}`,
                      messageEn: `Auto double-up failed: ${msg}`,
                    });
                  }
                }
              }
            }
            if (openBinaryForSymbol.length > 0) continue;
            if (now - bot.lastSignalAt < bot.cooldownMs) continue;

            const candles = await fetchCandlesForBot(bot.symbol, bot.timeframe);
            const signal = evaluateBotSignal(bot, candles);
            if (!signal) continue;

            const lastClose = candles[candles.length - 1]?.close ?? 0;
            const amount = bot.binaryAmount ?? 50;
            const durationMs = bot.binaryExpiryMs ?? defaultBinaryExpiryForLevel(bot.level);
            const direction = signal.side === "BUY" ? "UP" : "DOWN";
            openBinaryTrade({
              symbol: bot.symbol,
              direction,
              amount,
              durationMs,
              entryPrice: lastClose > 0 ? lastClose : undefined,
              source: "BOT",
              botId: bot.id,
            });
            const expLabel = formatDurationLabel(durationMs);

            updateBots((prev) =>
              prev.map((b) =>
                b.id === bot.id
                  ? {
                      ...b,
                      lastSignalAt: now,
                      lastReasonAr: signal.reasonAr,
                      lastReasonEn: signal.reasonEn,
                      tradesCount: b.tradesCount + 1,
                    }
                  : b,
              ),
            );
            pushLog({
              botId: bot.id,
              symbol: bot.symbol,
              action: signal.side,
              messageAr: `[بيناري ${expLabel} • $${amount}] ${direction === "UP" ? "صعود ↑" : "هبوط ↓"} — ${signal.reasonAr}`,
              messageEn: `[Binary ${expLabel} • $${amount}] ${direction} — ${signal.reasonEn}`,
            });
            continue;
          }

          const openForSymbol = positionsRef.current.filter(
            (p) => (p.symbolName ?? "") === bot.symbol,
          );

          // 1) Enforce max hold duration (e.g., 10 hours for Swing bot) even after app reopen
          for (const pos of openForSymbol) {
            const openedMs = new Date(pos.openedAt).getTime();
            if (Number.isFinite(openedMs) && now - openedMs >= bot.maxHoldMs) {
              onClosePosition(pos.id);
              pushLog({
                botId: bot.id,
                symbol: bot.symbol,
                action: "CLOSE",
                messageAr: `تم إغلاق الصفقة تلقائياً بعد انتهاء المدة القصوى`,
                messageEn: `Auto-closed position after max hold duration`,
              });
            }
          }

          // 2) Only open a new trade if no open position on this symbol & cooldown passed
          if (openForSymbol.length > 0) continue;
          if (now - bot.lastSignalAt < bot.cooldownMs) continue;

          const candles = await fetchCandlesForBot(bot.symbol, bot.timeframe);
          const signal = evaluateBotSignal(bot, candles);
          if (!signal) continue;

          await onPlaceOrder({
            accountId,
            symbol: bot.symbol,
            side: signal.side,
            type: "MARKET",
            quantity: bot.lotSize,
            stopLoss: signal.stopLoss,
            takeProfit: signal.takeProfit,
          });

          updateBots((prev) =>
            prev.map((b) =>
              b.id === bot.id
                ? {
                    ...b,
                    lastSignalAt: now,
                    lastReasonAr: signal.reasonAr,
                    lastReasonEn: signal.reasonEn,
                    tradesCount: b.tradesCount + 1,
                  }
                : b,
            ),
          );
          pushLog({
            botId: bot.id,
            symbol: bot.symbol,
            action: signal.side,
            messageAr: signal.reasonAr,
            messageEn: signal.reasonEn,
          });
        } catch (err) {
          const reason = err instanceof Error ? err.message : "Unknown error";
          pushLog({
            botId: bot.id,
            symbol: bot.symbol,
            action: "INFO",
            messageAr: `تعذر تنفيذ البوت: ${reason}`,
            messageEn: `Bot error: ${reason}`,
          });
        }
      }
    };

    const id = setInterval(() => void tick(), 3_000);
    return () => clearInterval(id);
  }, [updateBots, pushLog]);

  return { bots, logs, addBot, toggleBot, updateBot, deleteBot };
}
