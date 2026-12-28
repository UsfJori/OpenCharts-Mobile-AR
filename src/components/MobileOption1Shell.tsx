import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  BarChart2,
  Bot,
  ChevronDown,
  FileBarChart2,
  FolderOpen,
  History,
  KeyRound,
  Minus,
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
  setBalance,
  topUpBalance,
} from "../services/demo/engine.ts";
import type { Position } from "../services/schemas.ts";
import {
  FOREX_METAL_MAP,
  fetchTwelveDataQuote,
  getTwelveDataApiKey,
} from "../services/twelveData.ts";
import { toast } from "../services/toast.ts";
import { safeStorage } from "../lib/safe-storage.ts";
import { mark } from "../services/demo/engine.ts";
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
  closingPositionId: string | null;
  closingAll: boolean;
  onToggleTools?: () => void;
  showTools?: boolean;
  activeBotsCount: number;
  chartNode: ReactNode;
  botNode: ReactNode;
}

const MOBILE_TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h"];
const LOT_STEPS = [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5];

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
  closingPositionId,
  closingAll,
  onToggleTools,
  showTools = false,
  activeBotsCount,
  chartNode,
  botNode,
}: MobileOption1ShellProps) {
  const { lang, t } = useLanguage();
  const isAr = lang === "ar";

  const [tab, setTab] = useState<MobileNavTab>("trade");
  const [lotSize, setLotSize] = useState(0.1);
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

  const handleConfirmTopUp = () => {
    const val = parseFloat(topUpAmount);
    if (!Number.isFinite(val) || (topUpMode === "add" ? val <= 0 : val < 0)) {
      toast.warning(isAr ? "مبلغ غير صالح" : "Invalid amount", isAr ? "أدخل رقماً صحيحاً" : "Enter a valid number");
      return;
    }
    try {
      const next = topUpMode === "add" ? topUpBalance(val) : setBalance(val);
      toast.success(
        isAr ? "تم تحديث الرصيد" : "Balance Updated",
        `${isAr ? "الرصيد الجديد:" : "New balance:"} ${formatCurrency(next, 2)}`,
      );
      setShowTopUpModal(false);
    } catch {
      toast.error(isAr ? "تعذر تحديث الرصيد" : "Update failed", "");
    }
  };

  const navItems: Array<{ key: MobileNavTab; label: string; icon: typeof Activity; badge?: number }> = [
    { key: "trade", label: isAr ? "التداول" : "Trade", icon: BarChart2 },
    {
      key: "open",
      label: isAr ? "المفتوحة" : "Open",
      icon: FolderOpen,
      badge: positions.length > 0 ? positions.length : undefined,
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
      <header className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-border bg-[#0f1218]">
        {/* Symbol Dropdown Pill */}
        <button
          type="button"
          onClick={() => setShowSymbolModal(true)}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-secondary border border-border active:scale-95 transition"
        >
          <span className="font-mono font-bold text-sm">{selectedSymbol}</span>
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        </button>

        {/* Live Price */}
        <div className="flex flex-col items-center min-w-0">
          <span className="text-[10px] text-muted-foreground leading-none">
            {isAr ? "السعر الحالي" : "Live Price"}
          </span>
          <span className="font-mono font-bold text-sm text-[#0ecb81] leading-tight mt-0.5 tabular-nums">
            {liveMid > 0 ? formatNumber(liveMid, tickDecimals) : "--"}
          </span>
        </div>

        {/* Balance + Top-Up + Language Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTopUpMode("add");
              setTopUpAmount("1000");
              setShowTopUpModal(true);
            }}
            className="flex items-center gap-1 px-2 py-1 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 active:scale-95 transition"
            title={isAr ? "إعادة شحن الرصيد" : "Top up balance"}
          >
            <Wallet className="h-3 w-3 shrink-0" />
            <span className="font-mono font-bold text-xs tabular-nums">
              {formatCurrency(balance, 0)}
            </span>
            <Plus className="h-3 w-3 shrink-0" />
          </button>
          <LanguageToggleButton />
        </div>
      </header>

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

          {/* Chart fills remaining vertical space */}
          <div className="flex-1 min-h-0 relative flex flex-col overflow-hidden">
            {chartNode}
          </div>

          {/* Compact IQ Option / ExpertOption-style Order Controls */}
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
        </div>
      )}

      {/* ── OPEN POSITIONS TAB ── */}
      {tab === "open" && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 pb-6 space-y-2.5">
          <div className="flex items-center justify-between rounded-2xl bg-[#131722] border border-border p-3">
            <div>
              <div className="text-[11px] text-muted-foreground">
                {isAr ? `الصفقات المفتوحة (${positions.length})` : `Open Positions (${positions.length})`}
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

          {positions.length === 0 ? (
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
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="font-mono tabular-nums">
                      {isAr ? "الدخول:" : "Entry:"} {formatNumber(pos.entryPrice, 4)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onClosePosition(pos.id)}
                      disabled={closingPositionId === pos.id || closingAll}
                      className="px-3.5 py-1.5 rounded-xl bg-red-600/25 border border-red-500/45 text-red-300 font-bold text-xs active:scale-95 disabled:opacity-50"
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
          <div className="text-sm font-bold px-1">
            {isAr ? `سجل الصفقات المقفولة (${closedPositions.length})` : `Closed Trades (${closedPositions.length})`}
          </div>
          {closedPositions.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-sm">
              {isAr ? "لا توجد صفقات مقفولة بعد" : "No closed trades yet"}
            </div>
          ) : (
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
                    <span>{formatDate(c.closedAt)}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ── REPORTS TAB ── */}
      {tab === "reports" && (
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 pb-6 space-y-3">
          <div className="rounded-2xl bg-[#131722] border border-border p-4 flex items-center justify-between">
            <div>
              <div className="text-xs text-muted-foreground">{isAr ? "الرصيد الحالي" : "Balance"}</div>
              <div className="font-mono font-extrabold text-2xl text-emerald-400 tabular-nums">
                {formatCurrency(balance, 2)}
              </div>
              <div className="text-xs text-muted-foreground mt-1 font-mono tabular-nums">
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
              className="px-3.5 py-2.5 rounded-xl bg-emerald-500 text-black font-bold text-xs flex items-center gap-1 active:scale-95"
            >
              <Plus className="h-4 w-4" />
              <span>{isAr ? "شحن رصيد" : "Top Up"}</span>
            </button>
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
              value={`${positions.length}`}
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
                "relative flex flex-col items-center justify-center py-2 gap-0.5 text-[10px] font-bold transition",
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
