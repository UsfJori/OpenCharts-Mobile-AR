import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  BarChart2,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  CopyPlus,
  FileBarChart2,
  FolderOpen,
  History,
  KeyRound,
  Lock,
  Minus,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Star,
  Wallet,
  X,
} from "lucide-react";
import { LanguageToggleButton, useLanguage } from "../i18n/index.tsx";
import { cn, formatCurrency, formatDate, formatNumber, pnlClass } from "../lib/utils.ts";
import {
  getClosedPositions,
  getLastPrice,
  mark,
  setBalance,
  topUpBalance,
} from "../services/demo/engine.ts";
import {
  BINARY_EXPIRIES,
  calculateCashOutValue,
  doubleUpBinaryTrade,
  formatDurationLabel,
  getBinaryPayoutRate,
  getBinaryStats,
  openBinaryTrade,
  rolloverBinaryTrade,
  sellBinaryTradeEarly,
  setBinaryPayoutRate,
  type BinaryClosedTrade,
  type BinaryTrade,
  type TradingMode,
} from "../services/demo/binaryEngine.ts";
import type { Position } from "../services/schemas.ts";
import {
  FOREX_METAL_MAP,
  fetchTwelveDataQuote,
  getTwelveDataApiKey,
} from "../services/twelveData.ts";
import { toast } from "../services/toast.ts";
import { safeStorage } from "../lib/safe-storage.ts";
import type { Timeframe } from "../pages/trading/constants.ts";

export type MobileNavTab = "trade" | "open" | "closed" | "reports" | "bot";

export interface MobileSymbolItem {
  id?: string;
  name: string;
  displayName?: string | null;
  category?: string;
  isActive?: boolean;
}

export interface MobileOption1ShellProps {
  selectedSymbol: string;
  symbols: MobileSymbolItem[];
  onSymbolChange: (symbol: string) => void;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  tick?: { bid: number; ask: number; timestamp: number };
  tickDecimals: number;
  balance: number;
  equity: number;
  positions: Position[];
  onPlaceOrder: (side: "BUY" | "SELL", quantity: number) => void;
  onClosePosition: (positionId: string) => void;
  onCloseAllPositions: () => void;
  onModifyPosition?: (
    positionId: string,
    mods: { stopLoss?: number | null; takeProfit?: number | null },
  ) => void;
  closingPositionId: string | null;
  closingAll: boolean;
  onToggleTools?: () => void;
  showTools?: boolean;
  activeBotsCount: number;
  tradingMode: TradingMode;
  onTradingModeChange: (mode: TradingMode) => void;
  binaryOpen: BinaryTrade[];
  binaryClosed: BinaryClosedTrade[];
  getLivePrice: (symbol: string) => number;
  onBinaryChange: () => void;
  chartNode: ReactNode;
  botNode: ReactNode;
}

const MOBILE_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h"];
const LOT_STEPS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5];

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function MobileOption1Shell({
  selectedSymbol,
  symbols,
  onSymbolChange,
  timeframe,
  onTimeframeChange,
  tick,
  tickDecimals,
  balance,
  equity,
  positions,
  onPlaceOrder,
  onClosePosition,
  onCloseAllPositions,
  onModifyPosition,
  closingPositionId,
  closingAll,
  onToggleTools,
  showTools = false,
  activeBotsCount,
  tradingMode,
  onTradingModeChange,
  binaryOpen,
  binaryClosed,
  getLivePrice,
  onBinaryChange,
  chartNode,
  botNode,
}: MobileOption1ShellProps) {
  const { lang, t } = useLanguage();
  const isAr = lang === "ar";

  const [tab, setTab] = useState<MobileNavTab>("trade");
  const [lotSize, setLotSize] = useState(0.1);
  const [binaryAmount, setBinaryAmount] = useState(50);
  const [binaryAmountInput, setBinaryAmountInput] = useState("50");
  const [binaryExpiryMs, setBinaryExpiryMs] = useState(60_000);
  const [closedFilter, setClosedFilter] = useState<"all" | "normal" | "binary">("all");
  const [payoutInput, setPayoutInput] = useState(() =>
    String(Math.round(getBinaryPayoutRate() * 100)),
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [editingPos, setEditingPos] = useState<Position | null>(null);
  const [slInput, setSlInput] = useState("");
  const [tpInput, setTpInput] = useState("");
  const [showSymbolModal, setShowSymbolModal] = useState(false);
  const [symbolQuery, setSymbolQuery] = useState("");
  const [symbolCat, setSymbolCat] = useState<string>("ALL");
  const [showTopUpModal, setShowTopUpModal] = useState(false);
  const [topUpAmount, setTopUpAmount] = useState("1000");
  const [topUpMode, setTopUpMode] = useState<"add" | "set">("add");
  const [forexQuote, setForexQuote] = useState<{ bid: number; ask: number } | null>(null);
  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const saved = safeStorage.getItem("watchlist_favorites");
      return saved ? new Set(JSON.parse(saved)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });

  const isForexOrMetal = FOREX_METAL_MAP.has(selectedSymbol);
  const hasTdKey = Boolean(getTwelveDataApiKey());
  const payoutRate = getBinaryPayoutRate();
  const payoutPct = Math.round(payoutRate * 100);

  // 1-second clock for live countdown timers and early cash-out quotes
  useEffect(() => {
    if (binaryOpen.length === 0) return;
    const id = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(id);
  }, [binaryOpen.length]);

  // Live 15-second polling for active Forex/Metals symbol when Twelve Data API key is configured
  useEffect(() => {
    if (!isForexOrMetal || !hasTdKey) {
      setForexQuote(null);
      return;
    }
    let cancelled = false;
    const poll = async () => {
      try {
        const q = await fetchTwelveDataQuote(selectedSymbol);
        if (!cancelled && q) {
          setForexQuote({ bid: q.bid, ask: q.ask });
          mark(selectedSymbol, (q.bid + q.ask) / 2);
        }
      } catch {
        // Ignore transient network error
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 15_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [selectedSymbol, isForexOrMetal, hasTdKey]);

  const effectiveBid = tick?.bid ?? forexQuote?.bid ?? 0;
  const effectiveAsk = tick?.ask ?? forexQuote?.ask ?? 0;
  const liveMid = effectiveBid > 0 && effectiveAsk > 0 ? (effectiveBid + effectiveAsk) / 2 : 0;

  const totalOpenPnl = useMemo(
    () => positions.reduce((sum, p) => sum + (p.unrealizedPnl || 0), 0),
    [positions],
  );

  // Read closed positions directly from persisted engine state for instant Closed + Reports tabs
  const closedPositions = useMemo(() => {
    return getClosedPositions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, positions.length, balance]);

  const stats = useMemo(() => {
    const total = closedPositions.length;
    let wins = 0;
    let losses = 0;
    let realizedPnl = 0;
    let best = 0;
    let worst = 0;
    for (const c of closedPositions) {
      realizedPnl += c.realizedPnl;
      if (c.realizedPnl > 0) wins += 1;
      else if (c.realizedPnl < 0) losses += 1;
      if (c.realizedPnl > best) best = c.realizedPnl;
      if (c.realizedPnl < worst) worst = c.realizedPnl;
    }
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    return { total, wins, losses, realizedPnl, winRate, best, worst };
  }, [closedPositions]);

  const binaryStats = useMemo(() => {
    return getBinaryStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [binaryClosed.length, tab, balance]);

  const toggleFavorite = (sym: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(sym)) next.delete(sym);
      else next.add(sym);
      safeStorage.setItem("watchlist_favorites", JSON.stringify([...next]));
      return next;
    });
  };

  const filteredSymbols = useMemo(() => {
    const q = symbolQuery.trim().toLowerCase();
    return symbols
      .filter((s) => {
        if (symbolCat === "FAV" && !favorites.has(s.name)) return false;
        if (symbolCat !== "ALL" && symbolCat !== "FAV" && s.category !== symbolCat) return false;
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          (s.displayName ?? "").toLowerCase().includes(q) ||
          (s.category ?? "").toLowerCase().includes(q)
        );
      })
      .slice(0, 120);
  }, [symbols, symbolQuery, symbolCat, favorites]);

  const stepLot = (dir: -1 | 1) => {
    const idx = LOT_STEPS.findIndex((v) => v >= lotSize - 1e-6);
    const cur = idx === -1 ? 2 : idx;
    const nextIdx = Math.max(0, Math.min(LOT_STEPS.length - 1, cur + dir));
    setLotSize(LOT_STEPS[nextIdx]!);
  };

  const stepBinaryAmount = (dir: -1 | 1) => {
    setBinaryAmount((cur) => {
      const step = cur < 10 || (dir === -1 && cur <= 10) ? 1 : cur < 100 || (dir === -1 && cur <= 100) ? 5 : 25;
      const next = Math.max(1, Math.round((cur + dir * step) * 100) / 100);
      setBinaryAmountInput(String(next));
      return next;
    });
  };

  const stepBinaryExpiry = (dir: -1 | 1) => {
    const idx = BINARY_EXPIRIES.findIndex((e) => e.ms >= binaryExpiryMs);
    const cur = idx === -1 ? 4 : idx;
    const nextIdx = Math.max(0, Math.min(BINARY_EXPIRIES.length - 1, cur + dir));
    setBinaryExpiryMs(BINARY_EXPIRIES[nextIdx]!.ms);
  };

  const formatExpiryDisplay = (ms: number): string => {
    const totalSec = Math.round(ms / 1000);
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  };

  const handleOpenBinary = (direction: "UP" | "DOWN") => {
    const entry = liveMid > 0 ? liveMid : getLastPrice(selectedSymbol);
    try {
      const trade = openBinaryTrade({
        symbol: selectedSymbol,
        direction,
        amount: binaryAmount,
        durationMs: binaryExpiryMs,
        entryPrice: entry > 0 ? entry : undefined,
        payoutRate,
        source: "MANUAL",
      });
      onBinaryChange();
      toast.success(
        direction === "UP"
          ? isAr ? "تم فتح صفقة صعود ↑" : "CALL (UP) Opened ↑"
          : isAr ? "تم فتح صفقة هبوط ↓" : "PUT (DOWN) Opened ↓",
        `${trade.symbol} • $${trade.amount} • ${formatDurationLabel(trade.durationMs)} (+${payoutPct}%)`,
      );
    } catch (err) {
      toast.error(
        isAr ? "تعذر فتح الصفقة" : "Could not open trade",
        err instanceof Error ? err.message : "",
      );
    }
  };

  const handleSellEarly = (trade: BinaryTrade) => {
    const live = getLivePrice(trade.symbol) || getLastPrice(trade.symbol) || trade.entryPrice;
    try {
      const closed = sellBinaryTradeEarly(trade.id, live);
      onBinaryChange();
      toast.success(
        isAr ? "تم البيع المبكر" : "Sold Early",
        `${closed.symbol} • ${closed.profit >= 0 ? "+" : ""}${formatCurrency(closed.profit, 2)}`,
      );
    } catch (err) {
      toast.warning(
        isAr ? "البيع المبكر مقفل" : "Early sell unavailable",
        isAr ? "البيع المبكر يتقفل آخر 15 ثانية" : "Locked in the last 15 seconds",
      );
      void err;
    }
  };

  const handleRollover = (trade: BinaryTrade) => {
    const addAmt = trade.baseAmount ?? trade.amount;
    const addMs = trade.baseDurationMs ?? trade.durationMs;
    try {
      const updated = rolloverBinaryTrade(trade.id);
      onBinaryChange();
      toast.success(
        isAr ? "تم تمديد الصفقة" : "Trade Rolled Over",
        isAr
          ? `${trade.symbol} • +${formatDurationLabel(addMs)} • خصم $${addAmt} ← الإجمالي $${updated.amount}`
          : `${trade.symbol} • +${formatDurationLabel(addMs)} • +$${addAmt} → Total $${updated.amount}`,
      );
    } catch (err) {
      toast.error(
        isAr ? "تعذر التمديد" : "Rollover failed",
        err instanceof Error && err.message.includes("Insufficient")
          ? isAr
            ? `الرصيد غير كافي (مطلوب $${addAmt})`
            : `Insufficient balance (need $${addAmt})`
          : "",
      );
    }
  };

  const handleDoubleUp = (trade: BinaryTrade) => {
    const live = getLivePrice(trade.symbol) || getLastPrice(trade.symbol) || trade.entryPrice;
    try {
      doubleUpBinaryTrade(trade.id, live);
      onBinaryChange();
      toast.success(
        isAr ? "تم تعزيز الصفقة" : "Double Up Opened",
        `${trade.symbol} • $${trade.amount}`,
      );
    } catch (err) {
      toast.error(
        isAr ? "تعذر التعزيز" : "Double up failed",
        err instanceof Error ? err.message : "",
      );
    }
  };

  const handleSavePayout = () => {
    const pct = parseFloat(payoutInput);
    if (!Number.isFinite(pct) || pct < 10 || pct > 150) {
      toast.warning(isAr ? "نسبة غير صالحة" : "Invalid %", isAr ? "أدخل نسبة بين 10 و 150" : "Enter 10 - 150");
      return;
    }
    setBinaryPayoutRate(pct / 100);
    onBinaryChange();
    toast.success(isAr ? "تم تحديث نسبة العائد" : "Payout Updated", `${pct}%`);
  };

  const activeSymbolBinary = useMemo(
    () => binaryOpen.filter((t) => t.symbol === selectedSymbol),
    [binaryOpen, selectedSymbol],
  );

  const openEditSlTp = (pos: Position) => {
    setEditingPos(pos);
    setSlInput(pos.stopLoss != null && Number.isFinite(pos.stopLoss) ? String(pos.stopLoss) : "");
    setTpInput(pos.takeProfit != null && Number.isFinite(pos.takeProfit) ? String(pos.takeProfit) : "");
  };

  const handleSaveSlTp = () => {
    if (!editingPos || !onModifyPosition) return;
    const rawSl = slInput.trim();
    const rawTp = tpInput.trim();
    const stopLoss = rawSl === "" ? null : parseFloat(rawSl);
    const takeProfit = rawTp === "" ? null : parseFloat(rawTp);

    if (stopLoss !== null && (!Number.isFinite(stopLoss) || stopLoss <= 0)) {
      toast.warning(isAr ? "وقف خسارة غير صالح" : "Invalid Stop Loss", isAr ? "أدخل سعراً صحيحاً" : "Enter a valid price");
      return;
    }
    if (takeProfit !== null && (!Number.isFinite(takeProfit) || takeProfit <= 0)) {
      toast.warning(isAr ? "جني ربح غير صالح" : "Invalid Take Profit", isAr ? "أدخل سعراً صحيحاً" : "Enter a valid price");
      return;
    }

    onModifyPosition(editingPos.id, { stopLoss, takeProfit });
    toast.success(
      isAr ? "تم تحديث الصفقة" : "Position Updated",
      `${editingPos.symbolName} • SL: ${stopLoss ?? "—"} | TP: ${takeProfit ?? "—"}`,
    );
    setEditingPos(null);
  };

  const handleConfirmTopUp = () => {
    const val = parseFloat(topUpAmount);
    if (!Number.isFinite(val) || (topUpMode === "add" ? val <= 0 : val < 0)) {
      toast.warning(isAr ? "مبلغ غير صالح" : "Invalid amount", isAr ? "أدخل رقماً صحيحاً" : "Enter a valid number");
      return;
    }
    try {
      const next = topUpMode === "add" ? topUpBalance(val) : setBalance(val);
      onBinaryChange();
      toast.success(
        isAr ? "تم تحديث الرصيد" : "Balance Updated",
        `${isAr ? "الرصيد الجديد:" : "New balance:"} ${formatCurrency(next, 2)}`,
      );
      setShowTopUpModal(false);
    } catch {
      toast.error(isAr ? "تعذر تحديث الرصيد" : "Update failed", "");
    }
  };

  const totalOpenCount = positions.length + binaryOpen.length;

  const navItems: Array<{ key: MobileNavTab; label: string; icon: typeof Activity; badge?: number }> = [
    { key: "trade", label: isAr ? "التداول" : "Trade", icon: BarChart2 },
    {
      key: "open",
      label: isAr ? "المفتوحة" : "Open",
      icon: FolderOpen,
      badge: totalOpenCount > 0 ? totalOpenCount : undefined,
    },
    { key: "closed", label: isAr ? "المقفولة" : "Closed", icon: History },
    { key: "reports", label: isAr ? "التقارير" : "Reports", icon: FileBarChart2 },
    {
      key: "bot",
      label: isAr ? "البوت" : "Bot",
      icon: Bot,
      badge: activeBotsCount > 0 ? activeBotsCount : undefined,
    },
  ];

  return (
    <div className="md:hidden fixed inset-0 z-30 flex flex-col bg-[#0a0b0e] text-foreground overflow-hidden">
      {/* ── Top Clean Header ── */}
      <header className="shrink-0 flex items-center justify-between gap-1.5 sm:gap-2 px-2 sm:px-3 py-2 border-b border-border bg-[#0f1218]">
        {/* Symbol Dropdown Pill */}
        <button
          type="button"
          onClick={() => setShowSymbolModal(true)}
          className="flex items-center gap-1 min-h-[44px] px-2.5 sm:px-3 py-2 shrink-0 rounded-xl bg-secondary border border-border active:scale-95 transition"
        >
          <span className="font-mono font-bold text-xs sm:text-sm">{selectedSymbol}</span>
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
        </button>

        {/* Live Price */}
        <div className="flex flex-col items-center min-w-0 flex-1 px-1 overflow-hidden">
          <span className="text-[10px] text-muted-foreground leading-none max-w-full truncate">
            {isAr ? "السعر الحالي" : "Live Price"}
          </span>
          <span className="font-mono font-bold text-xs sm:text-sm text-[#0ecb81] leading-tight mt-0.5 tabular-nums whitespace-nowrap">
            {liveMid > 0 ? formatNumber(liveMid, tickDecimals) : "--"}
          </span>
        </div>

        {/* Balance + Top-Up + Language Toggle */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTopUpMode("add");
              setTopUpAmount("1000");
              setShowTopUpModal(true);
            }}
            className="flex items-center gap-1 min-h-[44px] px-2 sm:px-2.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 active:scale-95 transition"
            title={isAr ? "إعادة شحن الرصيد" : "Top up balance"}
          >
            <Wallet className="h-3.5 w-3.5 shrink-0" />
            <span className="font-mono font-bold text-xs tabular-nums whitespace-nowrap">
              {formatCurrency(balance, 0)}
            </span>
            <Plus className="h-3.5 w-3.5 shrink-0" />
          </button>
          <LanguageToggleButton />
        </div>
      </header>

      {/* ── Mode Toggle Bar: Normal vs Binary (80%) ── */}
      <div className="shrink-0 grid grid-cols-2 gap-1.5 px-2.5 py-1.5 bg-[#0b0e13] border-b border-border/60">
        <button
          type="button"
          onClick={() => onTradingModeChange("normal")}
          className={cn(
            "min-h-[38px] px-2 py-1.5 rounded-xl text-xs font-bold transition truncate",
            tradingMode === "normal"
              ? "bg-secondary text-foreground border border-border shadow-sm"
              : "bg-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          {isAr ? "تداول عادي (لوت)" : "Normal (Lot)"}
        </button>
        <button
          type="button"
          onClick={() => onTradingModeChange("binary")}
          className={cn(
            "min-h-[38px] px-2 py-1.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 min-w-0",
            tradingMode === "binary"
              ? "bg-amber-500 text-black shadow-sm"
              : "bg-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          <span className="truncate">{isAr ? "بيناري (وقت محدد)" : "Binary (Fixed)"}</span>
          <span
            className={cn(
              "shrink-0 px-1.5 py-0.5 rounded-md font-mono text-[10px] font-extrabold",
              tradingMode === "binary" ? "bg-black/20 text-black" : "bg-amber-500/20 text-amber-300",
            )}
          >
            +{payoutPct}%
          </span>
        </button>
      </div>

      {/* ── Main Content Area ── */}
      {tab === "trade" && (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Compact Timeframe Row + Tools Toggle */}
          <div className="shrink-0 flex items-center justify-between gap-1 px-2.5 py-1.5 border-b border-border/60 bg-[#0b0e13]">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {MOBILE_TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => onTimeframeChange(tf)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg font-mono text-xs font-bold transition",
                    tf === timeframe
                      ? "bg-[#0ecb81] text-black shadow-sm"
                      : "bg-secondary/70 text-muted-foreground hover:text-foreground",
                  )}
                >
                  {tf}
                </button>
              ))}
            </div>
            {onToggleTools && (
              <button
                type="button"
                onClick={onToggleTools}
                className={cn(
                  "flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] border shrink-0",
                  showTools
                    ? "bg-primary/20 border-primary text-primary"
                    : "bg-secondary/70 border-border text-muted-foreground",
                )}
                title={isAr ? "أدوات الرسم والمؤشرات" : "Drawing & indicators"}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{isAr ? "أدوات" : "Tools"}</span>
              </button>
            )}
          </div>

          {/* Forex missing key banner */}
          {isForexOrMetal && !hasTdKey && (
            <button
              type="button"
              onClick={() => setTab("bot")}
              className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 bg-amber-500/15 border-b border-amber-500/40 text-amber-200 text-[11px]"
            >
              <span className="flex items-center gap-1.5 text-start">
                <KeyRound className="h-3.5 w-3.5 shrink-0" />
                {isAr
                  ? "لتشغيل أسعار الفوركس والذهب الحية، أضف مفتاح Twelve Data المجاني"
                  : "Add free Twelve Data API key for live Forex & Gold prices"}
              </span>
              <span className="px-2 py-0.5 rounded bg-amber-400 text-black font-bold shrink-0">
                {isAr ? "إضافة" : "Add"}
              </span>
            </button>
          )}

          {/* Compact live binary trade tracker strip for active symbol */}
          {activeSymbolBinary.length > 0 && (
            <div className="shrink-0 flex flex-col gap-1 px-2.5 py-1.5 bg-[#0f131b] border-b border-amber-500/35">
              {activeSymbolBinary.slice(0, 2).map((bt) => {
                const curPrice = getLivePrice(bt.symbol) || getLastPrice(bt.symbol) || bt.entryPrice;
                const quote = calculateCashOutValue(bt, curPrice, nowMs);
                const isUp = bt.direction === "UP";
                return (
                  <div
                    key={bt.id}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded font-bold flex items-center gap-0.5 shrink-0",
                          isUp ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400",
                        )}
                      >
                        {isUp ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                        ${bt.amount}
                      </span>
                      <span
                        className={cn(
                          "font-mono font-extrabold tabular-nums shrink-0",
                          quote.lockedByTime ? "text-red-300" : "text-amber-300",
                        )}
                      >
                        {formatCountdown(quote.remainingMs)}
                      </span>
                      <span
                        className={cn(
                          "font-bold truncate",
                          quote.isTie
                            ? "text-muted-foreground"
                            : quote.isWinning
                              ? "text-emerald-400"
                              : "text-red-400",
                        )}
                      >
                        {quote.isTie
                          ? isAr ? "تعادل" : "TIE"
                          : quote.isWinning
                            ? isAr
                              ? `كسبان → $${(bt.amount * (1 + bt.payoutRate)).toFixed(0)}`
                              : `WIN → $${(bt.amount * (1 + bt.payoutRate)).toFixed(0)}`
                            : isAr
                              ? `خسران -$${bt.amount.toFixed(0)}`
                              : `-$${bt.amount.toFixed(0)}`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSellEarly(bt)}
                      disabled={!quote.allowed}
                      className={cn(
                        "px-2.5 py-1 rounded-lg font-bold text-[10px] shrink-0 flex items-center gap-1 active:scale-95",
                        quote.allowed
                          ? "bg-amber-500 text-black"
                          : "bg-secondary text-muted-foreground border border-border opacity-75",
                      )}
                    >
                      {quote.lockedByTime ? (
                        <>
                          <Lock className="h-2.5 w-2.5" />
                          <span>{isAr ? "مقفل 15ث" : "15s"}</span>
                        </>
                      ) : (
                        <span>{isAr ? `بيع $${quote.value.toFixed(0)}` : `Sell $${quote.value.toFixed(0)}`}</span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Chart fills remaining vertical space */}
          <div className="flex-1 min-h-0 relative flex flex-col overflow-hidden">
            {chartNode}
            {liveMid <= 0 && (
              <div className="pointer-events-none absolute inset-x-3 top-3 z-20 flex justify-center">
                <div className="rounded-xl bg-[#131722]/90 border border-amber-500/35 px-3 py-1.5 text-center text-[11px] font-medium text-amber-200 shadow">
                  {isAr
                    ? "جاري انتظار الأسعار المباشرة من Binance — تحقق من الاتصال أو قد تكون الخدمة مقيدة في منطقتك."
                    : "Waiting for live Binance price — check network connection or regional access."}
                </div>
              </div>
            )}
          </div>

          {/* Compact IQ Option / ExpertOption-style Order Controls */}
          {tradingMode === "normal" ? (
            <div className="shrink-0 px-3 pt-2 pb-2.5 bg-[#0f1218] border-t border-border space-y-2">
              {/* Lot Size Stepper */}
              <div className="flex items-center justify-between rounded-xl bg-secondary/80 border border-border px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => stepLot(-1)}
                  className="w-9 h-8 flex items-center justify-center rounded-lg bg-background border border-border active:scale-95"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <div className="flex flex-col items-center">
                  <span className="text-[10px] text-muted-foreground leading-none">
                    {isAr ? "حجم الصفقة (لوت)" : "Lot Size"}
                  </span>
                  <span className="font-mono font-bold text-base tabular-nums leading-tight">
                    {lotSize.toFixed(2)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => stepLot(1)}
                  className="w-9 h-8 flex items-center justify-center rounded-lg bg-background border border-border active:scale-95"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>

              {/* Big Side-by-Side BUY / SELL Buttons */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onPlaceOrder("BUY", lotSize)}
                  className="py-3 rounded-2xl bg-[#0ecb81] hover:bg-[#0cb874] active:scale-[0.98] text-black font-extrabold text-base shadow-lg transition flex items-center justify-center gap-1.5"
                >
                  <span>{isAr ? "شراء" : "BUY"}</span>
                  {effectiveAsk > 0 && (
                    <span className="font-mono text-xs opacity-80 tabular-nums">
                      {formatNumber(effectiveAsk, Math.min(tickDecimals, 2))}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onPlaceOrder("SELL", lotSize)}
                  className="py-3 rounded-2xl bg-[#f6465d] hover:bg-[#e53a50] active:scale-[0.98] text-white font-extrabold text-base shadow-lg transition flex items-center justify-center gap-1.5"
                >
                  <span>{isAr ? "بيع" : "SELL"}</span>
                  {effectiveBid > 0 && (
                    <span className="font-mono text-xs opacity-90 tabular-nums">
                      {formatNumber(effectiveBid, Math.min(tickDecimals, 2))}
                    </span>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="shrink-0 px-2.5 pt-2 pb-2.5 bg-[#0d1119] border-t border-border/80 space-y-2">
              {/* ExpertOption Signature Single Row: Expiry Stepper | Investment Stepper */}
              <div className="grid grid-cols-2 gap-1.5">
                {/* Auto Close / Expiry Stepper (5s .. 10h) */}
                <div className="flex items-center justify-between gap-0.5 rounded-2xl bg-[#161c28] border border-border/80 px-1 py-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => stepBinaryExpiry(-1)}
                    className="w-7 h-7 shrink-0 flex items-center justify-center rounded-xl bg-transparent text-muted-foreground hover:text-foreground active:bg-secondary/80"
                    aria-label="Decrease expiry"
                  >
                    <ChevronRight className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" />
                  </button>
                  <div className="flex flex-col items-center min-w-0 flex-1 overflow-hidden">
                    <span className="font-mono font-bold text-xs tabular-nums leading-none text-foreground whitespace-nowrap">
                      {formatExpiryDisplay(binaryExpiryMs)}
                    </span>
                    <span className="text-[10px] text-muted-foreground leading-tight mt-0.5 max-w-full truncate">
                      {isAr ? "إغلاق تلقائي" : "Auto close"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => stepBinaryExpiry(1)}
                    className="w-7 h-7 shrink-0 flex items-center justify-center rounded-xl bg-transparent text-muted-foreground hover:text-foreground active:bg-secondary/80"
                    aria-label="Increase expiry"
                  >
                    <ChevronLeft className="h-4 w-4 rtl:rotate-0 ltr:rotate-180" />
                  </button>
                </div>

                {/* Investment Amount Stepper */}
                <div className="flex items-center justify-between gap-0.5 rounded-2xl bg-[#161c28] border border-border/80 px-1 py-1.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => stepBinaryAmount(-1)}
                    className="w-7 h-7 shrink-0 flex items-center justify-center rounded-xl bg-transparent text-muted-foreground hover:text-foreground active:bg-secondary/80"
                    aria-label="Decrease amount"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <div className="flex flex-col items-center min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center justify-center w-full font-mono font-bold text-xs tabular-nums leading-none text-foreground">
                      <span className="shrink-0">$</span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={binaryAmountInput}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^0-9.]/g, "");
                          // Allow at most one decimal point and strip leading zeros (e.g. 0250 -> 250)
                          const dotIdx = raw.indexOf(".");
                          const cleaned =
                            dotIdx >= 0
                              ? raw.slice(0, dotIdx + 1) + raw.slice(dotIdx + 1).replace(/\./g, "")
                              : raw;
                          const normalized = cleaned.replace(/^0+(?=\d)/, "");
                          setBinaryAmountInput(normalized);
                          const v = parseFloat(normalized);
                          if (Number.isFinite(v) && v >= 0) {
                            setBinaryAmount(Math.round(v * 100) / 100);
                          } else if (normalized === "") {
                            setBinaryAmount(0);
                          }
                        }}
                        onBlur={() => {
                          const v = parseFloat(binaryAmountInput);
                          if (!Number.isFinite(v) || v < 1) {
                            setBinaryAmount(1);
                            setBinaryAmountInput("1");
                          } else {
                            const rounded = Math.round(v * 100) / 100;
                            setBinaryAmount(rounded);
                            setBinaryAmountInput(String(rounded));
                          }
                        }}
                        aria-label={isAr ? "مبلغ الاستثمار" : "Investment amount"}
                        className="w-full min-w-0 bg-transparent border-0 p-0 text-center font-mono font-bold text-xs tabular-nums outline-none focus:ring-0"
                      />
                    </div>
                    <span className="text-[10px] text-muted-foreground leading-tight mt-0.5 max-w-full truncate">
                      {isAr ? "الاستثمار" : "Investment"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => stepBinaryAmount(1)}
                    className="w-7 h-7 shrink-0 flex items-center justify-center rounded-xl bg-transparent text-muted-foreground hover:text-foreground active:bg-secondary/80"
                    aria-label="Increase amount"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* ExpertOption Signature Side-by-Side UP / DOWN Buttons with Payout % */}
              <div className="grid grid-cols-2 rounded-2xl overflow-hidden border border-border/80 bg-[#151b26] shadow-lg">
                <button
                  type="button"
                  onClick={() => handleOpenBinary("UP")}
                  className="relative overflow-hidden bg-[#151b26] py-3 px-3 flex items-center justify-between active:brightness-110 transition border-e border-border/70"
                >
                  <span
                    className="pointer-events-none absolute inset-y-0 -start-3 w-14 bg-[#0ecb81] opacity-90 -skew-x-[24deg]"
                    aria-hidden="true"
                  />
                  <ArrowUp className="relative z-10 h-5 w-5 text-black stroke-[3]" />
                  <div className="relative z-10 flex flex-col items-end leading-tight">
                    <span className="font-extrabold text-base text-[#0ecb81]">
                      {isAr ? "صعود" : "BUY"}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-emerald-300/90 tabular-nums">
                      {payoutPct}% • {isAr ? `هتاخد $${(binaryAmount * (1 + payoutRate)).toFixed(0)}` : `$${(binaryAmount * (1 + payoutRate)).toFixed(0)}`}
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleOpenBinary("DOWN")}
                  className="relative overflow-hidden bg-[#151b26] py-3 px-3 flex items-center justify-between active:brightness-110 transition"
                >
                  <div className="relative z-10 flex flex-col items-start leading-tight">
                    <span className="font-extrabold text-base text-[#f6465d]">
                      {isAr ? "هبوط" : "SELL"}
                    </span>
                    <span className="font-mono text-[11px] font-bold text-rose-300/90 tabular-nums">
                      {payoutPct}% • {isAr ? `هتاخد $${(binaryAmount * (1 + payoutRate)).toFixed(0)}` : `$${(binaryAmount * (1 + payoutRate)).toFixed(0)}`}
                    </span>
                  </div>
                  <ArrowDown className="relative z-10 h-5 w-5 text-white stroke-[3]" />
                  <span
                    className="pointer-events-none absolute inset-y-0 -end-3 w-14 bg-[#f6465d] opacity-95 skew-x-[24deg]"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── OPEN POSITIONS TAB ── */}
      {tab === "open" && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 pb-6 space-y-2.5">
          {/* Binary Open Trades Section */}
          {binaryOpen.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  {isAr ? `صفقات بيناري مفتوحة (${binaryOpen.length})` : `Open Binary Trades (${binaryOpen.length})`}
                </span>
                <span className="text-[10px] text-muted-foreground">
                  {isAr ? "البيع يتقفل آخر 15ث" : "Sell locks last 15s"}
                </span>
              </div>

              {binaryOpen.map((bt) => {
                const curPrice = getLivePrice(bt.symbol) || getLastPrice(bt.symbol) || bt.entryPrice;
                const quote = calculateCashOutValue(bt, curPrice, nowMs);
                const isUp = bt.direction === "UP";
                return (
                  <div
                    key={bt.id}
                    className="rounded-2xl bg-[#131722] border border-amber-500/35 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded-lg text-[11px] font-bold flex items-center gap-0.5 shrink-0",
                            isUp ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400",
                          )}
                        >
                          {isUp ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                          {isUp ? (isAr ? "صعود" : "UP") : isAr ? "هبوط" : "DOWN"}
                        </span>
                        <span className="font-mono font-bold text-sm truncate">{bt.symbol}</span>
                        <span className="font-mono text-xs text-muted-foreground shrink-0">
                          ${bt.amount}
                        </span>
                        {bt.rolledOverCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold shrink-0">
                            {isAr ? `ممددة ${bt.rolledOverCount}` : `R×${bt.rolledOverCount}`}
                          </span>
                        )}
                        {bt.source === "BOT" && (
                          <span className="px-1.5 py-0.5 rounded bg-primary/20 text-primary text-[9px] font-bold shrink-0">
                            BOT
                          </span>
                        )}
                      </div>
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-lg font-mono text-xs font-extrabold tabular-nums shrink-0",
                          quote.lockedByTime
                            ? "bg-red-500/25 text-red-300 border border-red-500/40"
                            : "bg-amber-500/20 text-amber-300",
                        )}
                      >
                        {formatCountdown(quote.remainingMs)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="text-muted-foreground">
                        {formatNumber(bt.entryPrice, 4)} → {formatNumber(curPrice, 4)}
                      </span>
                      <span
                        className={cn(
                          "font-bold text-xs px-2 py-0.5 rounded-md",
                          quote.isTie
                            ? "bg-secondary text-muted-foreground"
                            : quote.isWinning
                              ? "bg-emerald-500/20 text-emerald-400"
                              : "bg-red-500/20 text-red-400",
                        )}
                      >
                        {quote.isTie
                          ? isAr ? "تعادل" : "TIE"
                          : quote.isWinning
                            ? isAr
                              ? `كسبان → ${formatCurrency(bt.amount * (1 + bt.payoutRate), 2)}`
                              : `WIN → ${formatCurrency(bt.amount * (1 + bt.payoutRate), 2)}`
                            : isAr
                              ? `خسران -${formatCurrency(bt.amount, 2)}`
                              : `LOSS -${formatCurrency(bt.amount, 2)}`}
                      </span>
                    </div>

                    {/* Action Buttons: Early Sell (locked last 15s), Rollover (paid), Double Up */}
                    <div className="grid grid-cols-3 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSellEarly(bt)}
                        disabled={!quote.allowed}
                        className={cn(
                          "py-1.5 px-2 rounded-xl text-[11px] font-bold flex items-center justify-center gap-1 transition active:scale-95",
                          quote.allowed
                            ? "bg-amber-500 text-black"
                            : "bg-secondary text-muted-foreground border border-border opacity-75 cursor-not-allowed",
                        )}
                      >
                        {quote.lockedByTime ? (
                          <>
                            <Lock className="h-3 w-3 shrink-0" />
                            <span>{isAr ? "مقفل 15ث" : "Locked"}</span>
                          </>
                        ) : (
                          <span>
                            {isAr ? `بيع ${formatCurrency(quote.value, 1)}` : `Sell ${formatCurrency(quote.value, 1)}`}
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRollover(bt)}
                        className="py-1.5 px-1.5 rounded-xl bg-secondary border border-border text-foreground text-[10px] font-bold flex items-center justify-center gap-1 active:scale-95"
                      >
                        <Clock className="h-3 w-3 shrink-0 text-amber-300" />
                        <span className="truncate">
                          {isAr
                            ? `تمديد +${formatDurationLabel(bt.baseDurationMs ?? bt.durationMs)} ($${bt.baseAmount ?? bt.amount})`
                            : `+${formatDurationLabel(bt.baseDurationMs ?? bt.durationMs)} ($${bt.baseAmount ?? bt.amount})`}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDoubleUp(bt)}
                        className="py-1.5 px-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1 active:scale-95"
                      >
                        <CopyPlus className="h-3 w-3 shrink-0" />
                        <span>{isAr ? "تعزيز" : "2x"}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Normal Open Positions Section */}
          <div className="flex items-center justify-between rounded-2xl bg-[#131722] border border-border p-3">
            <div>
              <div className="text-[11px] text-muted-foreground">
                {isAr ? `الصفقات العادية المفتوحة (${positions.length})` : `Normal Open Positions (${positions.length})`}
              </div>
              <div className={cn("font-mono font-extrabold text-lg tabular-nums", pnlClass(totalOpenPnl))}>
                {totalOpenPnl >= 0 ? "+" : ""}
                {formatCurrency(totalOpenPnl, 2)}
              </div>
            </div>
            {positions.length > 0 && (
              <button
                type="button"
                onClick={onCloseAllPositions}
                disabled={closingAll}
                className="px-3.5 py-2 rounded-xl bg-red-600/25 border border-red-500/45 text-red-300 font-bold text-xs active:scale-95 disabled:opacity-50"
              >
                {closingAll ? (isAr ? "جاري الإغلاق…" : "Closing…") : isAr ? "إغلاق الكل" : "Close All"}
              </button>
            )}
          </div>

          {positions.length === 0 && binaryOpen.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-sm">
              {isAr ? "لا توجد صفقات مفتوحة حالياً" : "No open positions"}
            </div>
          ) : (
            positions.map((pos) => {
              const isLong = pos.side === "LONG" || (pos.side as string) === "BUY";
              return (
                <div
                  key={pos.id}
                  className="rounded-2xl bg-[#131722] border border-border p-3 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-lg text-[11px] font-bold",
                          isLong ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400",
                        )}
                      >
                        {isLong ? (isAr ? "شراء" : "BUY") : isAr ? "بيع" : "SELL"}
                      </span>
                      <span className="font-mono font-bold text-sm">{pos.symbolName}</span>
                      <span className="font-mono text-xs text-muted-foreground">{pos.quantity}</span>
                    </div>
                    <span className={cn("font-mono font-bold text-base tabular-nums", pnlClass(pos.unrealizedPnl))}>
                      {pos.unrealizedPnl >= 0 ? "+" : ""}
                      {formatCurrency(pos.unrealizedPnl, 2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="font-mono tabular-nums">
                      {isAr ? "الدخول:" : "Entry:"} {formatNumber(pos.entryPrice, 4)}
                    </span>
                    <div className="flex items-center gap-1.5 font-mono text-[10px]">
                      <span className={cn("px-1.5 py-0.5 rounded", pos.stopLoss ? "bg-red-500/20 text-red-300" : "bg-secondary text-muted-foreground")}>
                        SL: {pos.stopLoss ? formatNumber(pos.stopLoss, 2) : "—"}
                      </span>
                      <span className={cn("px-1.5 py-0.5 rounded", pos.takeProfit ? "bg-emerald-500/20 text-emerald-300" : "bg-secondary text-muted-foreground")}>
                        TP: {pos.takeProfit ? formatNumber(pos.takeProfit, 2) : "—"}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {onModifyPosition && (
                      <button
                        type="button"
                        onClick={() => openEditSlTp(pos)}
                        className="py-1.5 px-3 rounded-xl bg-secondary border border-border text-foreground font-bold text-xs flex items-center justify-center gap-1 active:scale-95"
                      >
                        <Pencil className="h-3 w-3 text-primary" />
                        <span>{isAr ? "تعديل SL / TP" : "Edit SL / TP"}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onClosePosition(pos.id)}
                      disabled={closingPositionId === pos.id || closingAll}
                      className={cn(
                        "py-1.5 px-3 rounded-xl bg-red-600/25 border border-red-500/45 text-red-300 font-bold text-xs active:scale-95 disabled:opacity-50",
                        !onModifyPosition && "col-span-2",
                      )}
                    >
                      {closingPositionId === pos.id
                        ? isAr ? "جاري الإغلاق…" : "Closing…"
                        : isAr ? "إغلاق الصفقة" : "Close"}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ── CLOSED POSITIONS / HISTORY TAB ── */}
      {tab === "closed" && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 pb-6 space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="text-sm font-bold">
              {isAr ? "سجل الصفقات المقفولة" : "Closed Trades"}
            </div>
            <div className="flex gap-1 text-[10px] font-bold">
              {(
                [
                  { id: "all", label: isAr ? "الكل" : "All" },
                  { id: "binary", label: isAr ? `بيناري (${binaryClosed.length})` : `Binary (${binaryClosed.length})` },
                  { id: "normal", label: isAr ? `عادي (${closedPositions.length})` : `Normal (${closedPositions.length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setClosedFilter(f.id)}
                  className={cn(
                    "px-2 py-1 rounded-lg border",
                    closedFilter === f.id
                      ? "bg-[#0ecb81] text-black border-[#0ecb81]"
                      : "bg-secondary text-muted-foreground border-border",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {closedFilter !== "normal" &&
            binaryClosed.map((c) => {
              const isUp = c.direction === "UP";
              const statusLabel =
                c.status === "WIN"
                  ? isAr ? "ربح" : "WIN"
                  : c.status === "LOSS"
                    ? isAr ? "خسارة" : "LOSS"
                    : c.status === "TIE"
                      ? isAr ? "تعادل" : "TIE"
                      : isAr ? "بيع مبكر" : "SOLD";
              const statusClass =
                c.status === "WIN"
                  ? "bg-emerald-500/20 text-emerald-400"
                  : c.status === "LOSS"
                    ? "bg-red-500/20 text-red-400"
                    : "bg-amber-500/20 text-amber-300";
              return (
                <div
                  key={c.id}
                  className="rounded-2xl bg-[#131722] border border-amber-500/25 p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded-lg text-[10px] font-bold flex items-center gap-0.5 shrink-0",
                          isUp ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400",
                        )}
                      >
                        {isUp ? "↑" : "↓"} {isAr ? "بيناري" : "BIN"}
                      </span>
                      <span className="font-mono font-bold text-sm truncate">{c.symbol}</span>
                      <span className={cn("px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0", statusClass)}>
                        {statusLabel}
                      </span>
                    </div>
                    <span className={cn("font-mono font-bold text-base tabular-nums shrink-0", pnlClass(c.profit))}>
                      {c.profit >= 0 ? "+" : ""}
                      {formatCurrency(c.profit, 2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono tabular-nums">
                    <span>
                      ${c.amount} • {formatNumber(c.entryPrice, 4)} → {formatNumber(c.exitPrice, 4)}
                    </span>
                    <span>{formatDate(new Date(c.closedAt).toISOString())}</span>
                  </div>
                </div>
              );
            })}

          {closedFilter !== "binary" &&
            closedPositions.map((c) => {
              const isLong = c.side === "LONG" || (c.side as string) === "BUY";
              return (
                <div key={c.id} className="rounded-2xl bg-[#131722] border border-border p-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "px-2 py-0.5 rounded-lg text-[11px] font-bold",
                          isLong ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400",
                        )}
                      >
                        {isLong ? (isAr ? "شراء" : "BUY") : isAr ? "بيع" : "SELL"}
                      </span>
                      <span className="font-mono font-bold text-sm">{c.symbolName}</span>
                      <span className="font-mono text-xs text-muted-foreground">{c.quantity}</span>
                    </div>
                    <span className={cn("font-mono font-bold text-base tabular-nums", pnlClass(c.realizedPnl))}>
                      {c.realizedPnl >= 0 ? "+" : ""}
                      {formatCurrency(c.realizedPnl, 2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono tabular-nums">
                    <span>
                      {formatNumber(c.entryPrice, 4)} → {formatNumber(c.exitPrice, 4)}
                    </span>
                    <span>{c.closedAt ? formatDate(c.closedAt) : "—"}</span>
                  </div>
                </div>
              );
            })}

          {((closedFilter === "all" && closedPositions.length === 0 && binaryClosed.length === 0) ||
            (closedFilter === "binary" && binaryClosed.length === 0) ||
            (closedFilter === "normal" && closedPositions.length === 0)) && (
            <div className="text-center py-12 text-muted-foreground text-sm">
              {isAr ? "لا توجد صفقات مقفولة بعد" : "No closed trades yet"}
            </div>
          )}
        </div>
      )}

      {/* ── REPORTS TAB ── */}
      {tab === "reports" && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 pb-6 space-y-3">
          <div className="rounded-2xl bg-[#131722] border border-border p-4 flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs text-muted-foreground">{isAr ? "الرصيد الحالي" : "Balance"}</div>
              <div className="font-mono font-extrabold text-xl sm:text-2xl text-emerald-400 tabular-nums truncate">
                {formatCurrency(balance, 2)}
              </div>
              <div className="text-xs text-muted-foreground mt-1 font-mono tabular-nums truncate">
                {isAr ? "السيولة:" : "Equity:"} {formatCurrency(equity, 2)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setTopUpMode("add");
                setTopUpAmount("1000");
                setShowTopUpModal(true);
              }}
              className="px-3.5 py-2.5 rounded-xl bg-emerald-500 text-black font-bold text-xs flex items-center gap-1 whitespace-nowrap shrink-0 active:scale-95"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>{isAr ? "شحن رصيد" : "Top Up"}</span>
            </button>
          </div>

          {/* Binary Payout Setting Card */}
          <div className="rounded-2xl bg-[#131722] border border-amber-500/35 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
              <span className="font-bold text-amber-300">
                {isAr ? "إعدادات البيناري (نسبة العائد)" : "Binary Payout Setting"}
              </span>
              <span className="text-[10px] text-muted-foreground">
                {isAr ? "البيع يتقفل آخر 15ث" : "Sell locked last 15s"}
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <input
                type="text"
                inputMode="numeric"
                value={payoutInput}
                onChange={(e) => setPayoutInput(e.target.value.replace(/[^0-9]/g, ""))}
                className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-background border border-border font-mono font-bold text-sm"
                placeholder="80"
              />
              <span className="font-mono font-bold text-sm text-muted-foreground shrink-0 px-0.5">%</span>
              <button
                type="button"
                onClick={handleSavePayout}
                className="px-4 py-2 rounded-xl bg-amber-500 text-black font-bold text-xs shrink-0 whitespace-nowrap active:scale-95"
              >
                {isAr ? "حفظ" : "Save"}
              </button>
            </div>
          </div>

          {/* Binary Stats Section */}
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-amber-300 px-1">
              {isAr ? "تقرير البيناري" : "Binary Report"}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <ReportCard
                label={isAr ? "صافي البيناري" : "Binary Net P&L"}
                value={`${binaryStats.netProfit >= 0 ? "+" : ""}${formatCurrency(binaryStats.netProfit, 2)}`}
                valueClass={pnlClass(binaryStats.netProfit)}
              />
              <ReportCard
                label={isAr ? "نسبة الفوز (بيناري)" : "Binary Win Rate"}
                value={`${binaryStats.winRate.toFixed(1)}%`}
                valueClass={binaryStats.winRate >= 50 ? "text-emerald-400" : "text-amber-300"}
              />
              <ReportCard
                label={isAr ? "ربح / خسارة" : "Wins / Losses"}
                value={`${binaryStats.wins} / ${binaryStats.losses}`}
              />
              <ReportCard
                label={isAr ? "بيع مبكر / تعادل" : "Early Sell / Tie"}
                value={`${binaryStats.cashedOut} / ${binaryStats.ties}`}
              />
            </div>
          </div>

          {/* Normal Trading Stats Section */}
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-muted-foreground px-1">
              {isAr ? "تقرير التداول العادي" : "Normal Trading Report"}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <ReportCard
                label={isAr ? "صافي الربح المحقق" : "Realized P&L"}
                value={`${stats.realizedPnl >= 0 ? "+" : ""}${formatCurrency(stats.realizedPnl, 2)}`}
                valueClass={pnlClass(stats.realizedPnl)}
              />
              <ReportCard
                label={isAr ? "نسبة النجاح" : "Win Rate"}
                value={`${stats.winRate.toFixed(1)}%`}
                valueClass={stats.winRate >= 50 ? "text-emerald-400" : "text-amber-300"}
              />
              <ReportCard
                label={isAr ? "إجمالي الصفقات" : "Total Trades"}
                value={`${stats.total}`}
              />
              <ReportCard
                label={isAr ? "مفتوحة حالياً" : "Open Now"}
                value={`${totalOpenCount}`}
              />
              <ReportCard
                label={isAr ? "صفقات رابحة" : "Winning"}
                value={`${stats.wins}`}
                valueClass="text-emerald-400"
              />
              <ReportCard
                label={isAr ? "صفقات خاسرة" : "Losing"}
                value={`${stats.losses}`}
                valueClass="text-red-400"
              />
              <ReportCard
                label={isAr ? "أفضل صفقة" : "Best Trade"}
                value={stats.best > 0 ? `+${formatCurrency(stats.best, 2)}` : "$0.00"}
                valueClass="text-emerald-400"
              />
              <ReportCard
                label={isAr ? "أسوأ صفقة" : "Worst Trade"}
                value={stats.worst < 0 ? formatCurrency(stats.worst, 2) : "$0.00"}
                valueClass="text-red-400"
              />
            </div>
          </div>
        </div>
      )}

      {/* ── BOT TAB ── */}
      {tab === "bot" && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[#0b0e13]">{botNode}</div>
      )}

      {/* ── Bottom Navigation Bar (5 clear labeled tabs) ── */}
      <nav className="shrink-0 grid grid-cols-5 border-t border-border bg-[#0f1218] pb-[env(safe-area-inset-bottom)]">
        {navItems.map((item) => {
          const active = tab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={cn(
                "relative flex flex-col items-center justify-center bg-transparent py-2 gap-0.5 text-[10px] font-bold transition focus:outline-none focus-visible:outline-none",
                active ? "text-[#0ecb81]" : "text-muted-foreground",
              )}
            >
              <div className="relative">
                <item.icon className="h-5 w-5" />
                {item.badge !== undefined && (
                  <span className="absolute -top-1.5 -end-2.5 px-1 min-w-[16px] h-4 rounded-full bg-primary text-primary-foreground text-[9px] font-extrabold flex items-center justify-center">
                    {item.badge}
                  </span>
                )}
              </div>
              <span>{item.label}</span>
              {active && <span className="absolute bottom-0 w-8 h-0.5 rounded-full bg-[#0ecb81]" />}
            </button>
          );
        })}
      </nav>

      {/* ── Symbol Search Modal (All Binance Crypto + Forex + Metals) ── */}
      {showSymbolModal && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 flex flex-col"
          onClick={() => setShowSymbolModal(false)}
        >
          <div
            className="bg-[#0f1218] border-b border-border flex flex-col max-h-[85vh] rounded-b-3xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 p-3 border-b border-border">
              <Search className="h-4 w-4 text-muted-foreground shrink-0" />
              <input
                autoFocus
                value={symbolQuery}
                onChange={(e) => setSymbolQuery(e.target.value)}
                placeholder={isAr ? "ابحث: BTC, ذهب, XAUUSD, EURUSD..." : "Search: BTC, Gold, XAUUSD, EURUSD..."}
                className="flex-1 min-w-0 bg-transparent text-sm outline-none"
              />
              <button
                type="button"
                onClick={() => setShowSymbolModal(false)}
                className="p-1.5 rounded-lg bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex gap-1.5 px-3 py-2 border-b border-border overflow-x-auto no-scrollbar text-[11px]">
              {[
                { id: "ALL", label: t("All") },
                { id: "FAV", label: isAr ? "المفضلة ★" : "Favorites ★" },
                { id: "CRYPTO", label: t("CRYPTO") },
                { id: "FOREX", label: t("FOREX") },
                { id: "METALS", label: t("METALS") },
              ].map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSymbolCat(c.id)}
                  className={cn(
                    "px-2.5 py-1 rounded-full font-bold whitespace-nowrap",
                    symbolCat === c.id ? "bg-[#0ecb81] text-black" : "bg-secondary text-muted-foreground",
                  )}
                >
                  {c.label}
                </button>
              ))}
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-border/40">
              {filteredSymbols.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  {t("No symbols found")}
                </div>
              ) : (
                filteredSymbols.map((s) => {
                  const isFav = favorites.has(s.name);
                  return (
                    <div
                      key={s.name}
                      className={cn(
                        "flex items-center justify-between px-3 py-2.5 active:bg-secondary",
                        s.name === selectedSymbol && "bg-secondary/70",
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSymbolChange(s.name);
                          setShowSymbolModal(false);
                          setSymbolQuery("");
                        }}
                        className="flex-1 flex flex-col items-start text-start"
                      >
                        <span className="font-mono font-bold text-sm">{s.name}</span>
                        {s.displayName && (
                          <span className="text-[11px] text-muted-foreground">{s.displayName}</span>
                        )}
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[10px] px-2 py-0.5 rounded bg-secondary text-muted-foreground">
                          {t(s.category || "")}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleFavorite(s.name)}
                          className="p-1"
                        >
                          <Star
                            className={cn(
                              "h-4 w-4",
                              isFav ? "fill-amber-400 text-amber-400" : "text-muted-foreground",
                            )}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Top-Up / Set Balance Modal ── */}
      {showTopUpModal && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowTopUpModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[#131722] border border-border p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Wallet className="h-5 w-5 text-emerald-400" />
                {isAr ? "إعادة شحن الرصيد" : "Top Up Balance"}
              </h3>
              <button
                type="button"
                onClick={() => setShowTopUpModal(false)}
                className="p-1 rounded-lg bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 bg-secondary p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setTopUpMode("add")}
                className={cn(
                  "py-2 rounded-lg transition",
                  topUpMode === "add" ? "bg-[#0ecb81] text-black" : "text-muted-foreground",
                )}
              >
                {isAr ? "إضافة مبلغ" : "Add Funds"}
              </button>
              <button
                type="button"
                onClick={() => setTopUpMode("set")}
                className={cn(
                  "py-2 rounded-lg transition",
                  topUpMode === "set" ? "bg-[#0ecb81] text-black" : "text-muted-foreground",
                )}
              >
                {isAr ? "تحديد رصيد جديد" : "Set Exact"}
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">
                {topUpMode === "add"
                  ? isAr ? "عايز تشحن بكام؟ (USD)" : "How much to add? (USD)"
                  : isAr ? "اكتب الرصيد الجديد (USD)" : "Enter new balance (USD)"}
              </label>
              <input
                type="number"
                inputMode="decimal"
                autoFocus
                value={topUpAmount}
                onChange={(e) => setTopUpAmount(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-background border border-border font-mono font-bold text-lg text-center tabular-nums"
              />
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {["500", "1000", "10000", "100000"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setTopUpAmount(preset)}
                  className="py-1.5 rounded-lg bg-secondary hover:bg-secondary/80 font-mono text-[11px] font-bold"
                >
                  ${Number(preset).toLocaleString("en-US")}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleConfirmTopUp}
              className="w-full py-3 rounded-2xl bg-[#0ecb81] text-black font-extrabold text-sm active:scale-[0.98] transition"
            >
              {topUpMode === "add"
                ? isAr ? "شحن الرصيد الآن" : "Add Funds Now"
                : isAr ? "تعيين الرصيد الجديد" : "Set Balance"}
            </button>
          </div>
        </div>
      )}

      {/* ── Edit Stop Loss / Take Profit Modal (Normal Positions) ── */}
      {editingPos && (
        <div
          className="fixed inset-0 z-[100] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setEditingPos(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[#131722] border border-border p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-base flex items-center gap-2">
                <Pencil className="h-4 w-4 text-primary" />
                {isAr ? `تعديل الصفقة • ${editingPos.symbolName}` : `Edit ${editingPos.symbolName}`}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPos(null)}
                className="p-1 rounded-lg bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex items-center justify-between text-xs text-muted-foreground rounded-xl bg-secondary/60 px-3 py-2 font-mono tabular-nums">
              <span>{isAr ? "الدخول:" : "Entry:"} {formatNumber(editingPos.entryPrice, 4)}</span>
              <span>
                {isAr ? "الحالي:" : "Current:"}{" "}
                {formatNumber(
                  getLivePrice(editingPos.symbolName ?? "") || editingPos.currentPrice || editingPos.entryPrice,
                  4,
                )}
              </span>
            </div>

            <div className="space-y-2.5">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label className="text-red-300 font-bold">
                    {isAr ? "وقف الخسارة (Stop Loss)" : "Stop Loss (SL)"}
                  </label>
                  {slInput && (
                    <button
                      type="button"
                      onClick={() => setSlInput("")}
                      className="text-[10px] text-muted-foreground underline"
                    >
                      {isAr ? "مسح" : "Clear"}
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  value={slInput}
                  onChange={(e) => setSlInput(e.target.value)}
                  placeholder={isAr ? "بدون وقف خسارة" : "None"}
                  className="w-full px-3 py-2.5 rounded-xl bg-background border border-red-500/40 font-mono font-bold text-base text-center tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label className="text-emerald-300 font-bold">
                    {isAr ? "جني الربح (Take Profit)" : "Take Profit (TP)"}
                  </label>
                  {tpInput && (
                    <button
                      type="button"
                      onClick={() => setTpInput("")}
                      className="text-[10px] text-muted-foreground underline"
                    >
                      {isAr ? "مسح" : "Clear"}
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  value={tpInput}
                  onChange={(e) => setTpInput(e.target.value)}
                  placeholder={isAr ? "بدون جني ربح" : "None"}
                  className="w-full px-3 py-2.5 rounded-xl bg-background border border-emerald-500/40 font-mono font-bold text-base text-center tabular-nums"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveSlTp}
              className="w-full py-3 rounded-2xl bg-[#0ecb81] text-black font-extrabold text-sm active:scale-[0.98] transition"
            >
              {isAr ? "حفظ SL / TP" : "Save SL / TP"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ReportCard({
  label,
  value,
  valueClass,
}: {
  label: string;
  value: string;
  valueClass?: string;
}) {
  return (
    <div className="rounded-2xl bg-[#131722] border border-border p-3 space-y-1">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={cn("font-mono font-extrabold text-base tabular-nums", valueClass ?? "text-foreground")}>
        {value}
      </div>
    </div>
  );
}
