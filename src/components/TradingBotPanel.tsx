import { useMemo, useState } from "react";
import { Bot, KeyRound, Play, Pause, Plus, Trash2, ArrowUpRight, Clock } from "lucide-react";
import { useLanguage } from "../i18n/index.tsx";
import {
  BOT_LEVELS,
  BOT_PLANS,
  BOT_STRATEGIES,
  type BotInstance,
  type BotLevel,
  type BotLogEntry,
  type BotPlan,
  type BotStrategy,
  type BotTimeframe,
  createBotInstance,
  defaultBinaryExpiryForLevel,
} from "../lib/trading-bot/engine.ts";
import {
  BINARY_EXPIRIES,
  formatDurationLabel,
  getBinaryPayoutRate,
  type TradingMode,
} from "../services/demo/binaryEngine.ts";
import { getTwelveDataApiKey, setTwelveDataApiKey } from "../services/twelveData.ts";
import { toast } from "../services/toast.ts";
import { cn } from "../lib/utils.ts";

export interface TradingBotPanelProps {
  symbols: Array<{ name: string; displayName?: string | null; category?: string }>;
  selectedSymbol: string;
  tradingMode?: TradingMode;
  bots: BotInstance[];
  logs: BotLogEntry[];
  onAddBot: (bot: BotInstance) => void;
  onToggleBot: (botId: string) => void;
  onDeleteBot: (botId: string) => void;
  onJumpToBot: (symbol: string, timeframe: BotTimeframe) => void;
}

export function TradingBotPanel({
  symbols,
  selectedSymbol,
  tradingMode = "normal",
  bots,
  logs,
  onAddBot,
  onToggleBot,
  onDeleteBot,
  onJumpToBot,
}: TradingBotPanelProps) {
  const { lang } = useLanguage();
  const isAr = lang === "ar";

  const [symbol, setSymbol] = useState(selectedSymbol);
  const [symbolQuery, setSymbolQuery] = useState("");
  const [botMode, setBotMode] = useState<TradingMode>(tradingMode);
  const [binaryAmount, setBinaryAmount] = useState(50);
  const [binaryExpiryMs, setBinaryExpiryMs] = useState(defaultBinaryExpiryForLevel("scalp"));
  const [level, setLevel] = useState<BotLevel>("scalp");
  const [strategy, setStrategy] = useState<BotStrategy>("ema_rsi");
  const [plan, setPlan] = useState<BotPlan>("balanced");
  const [customTf, setCustomTf] = useState<BotTimeframe>(BOT_LEVELS.scalp.defaultTimeframe);
  const [showApiKey, setShowApiKey] = useState(false);
  const [tdKey, setTdKey] = useState(() => getTwelveDataApiKey());
  const payoutPct = Math.round(getBinaryPayoutRate() * 100);

  const filteredSymbols = useMemo(() => {
    const q = symbolQuery.trim().toLowerCase();
    if (!q) return symbols.slice(0, 40);
    return symbols
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.displayName ?? "").toLowerCase().includes(q) ||
          (s.category ?? "").toLowerCase().includes(q),
      )
      .slice(0, 40);
  }, [symbols, symbolQuery]);

  const handleSelectLevel = (next: BotLevel) => {
    setLevel(next);
    const tf = BOT_LEVELS[next].defaultTimeframe;
    setCustomTf(tf);
    setBinaryExpiryMs(defaultBinaryExpiryForLevel(next));
    onJumpToBot(symbol, tf);
  };

  const handleCreateBot = () => {
    const instance = createBotInstance({
      symbol,
      level,
      timeframe: customTf,
      strategy,
      plan,
      mode: botMode,
      binaryAmount: botMode === "binary" ? binaryAmount : undefined,
      binaryExpiryMs: botMode === "binary" ? binaryExpiryMs : undefined,
    });
    onAddBot(instance);
    onJumpToBot(instance.symbol, instance.timeframe);
    toast.success(
      isAr ? "تم تشغيل البوت" : "Bot Started",
      botMode === "binary"
        ? isAr
          ? `${instance.symbol} • بيناري ${formatDurationLabel(binaryExpiryMs)} ($${binaryAmount})`
          : `${instance.symbol} • Binary ${formatDurationLabel(binaryExpiryMs)} ($${binaryAmount})`
        : isAr
          ? `${instance.symbol} • ${BOT_LEVELS[instance.level].labelAr} (${instance.timeframe})`
          : `${instance.symbol} • ${BOT_LEVELS[instance.level].labelEn} (${instance.timeframe})`,
    );
  };

  const handleSaveTdKey = () => {
    setTwelveDataApiKey(tdKey);
    toast.success(
      isAr ? "تم حفظ المفتاح" : "API Key Saved",
      isAr ? "بيانات الفوركس والمعادن جاهزة الآن" : "Forex & Metals feed is ready",
    );
    setShowApiKey(false);
  };

  const levelSpec = BOT_LEVELS[level];

  return (
    <div className="p-3 pb-6 space-y-3 text-xs">
      {/* Header + API Key toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-sm text-foreground min-w-0">
          <Bot className="h-4 w-4 text-primary shrink-0" />
          <span className="truncate">{isAr ? "بوت التداول الآلي (تجريبي)" : "Auto Trading Bot (Paper)"}</span>
        </div>
        <button
          type="button"
          onClick={() => setShowApiKey((v) => !v)}
          className="flex items-center gap-1 px-2 py-1 rounded-lg border border-border bg-secondary hover:bg-secondary/80 text-[11px] shrink-0"
        >
          <KeyRound className="h-3 w-3 text-amber-400" />
          <span>{isAr ? "مفتاح فوركس" : "Forex Key"}</span>
        </button>
      </div>

      {/* Twelve Data API Key Box */}
      {showApiKey && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 space-y-2">
          <div className="text-[11px] text-amber-200">
            {isAr
              ? "أدخل مفتاح Twelve Data المجاني لتفعيل أسعار الفوركس والذهب والفضة الحية (يُحفظ على موبايلك فقط):"
              : "Enter your free Twelve Data API key to enable live Forex, Gold & Silver (stored locally on your device):"}
          </div>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={tdKey}
              onChange={(e) => setTdKey(e.target.value)}
              placeholder="Twelve Data API Key..."
              className="flex-1 min-w-0 px-2 py-1.5 rounded-lg bg-background border border-border font-mono text-[11px]"
            />
            <button
              type="button"
              onClick={handleSaveTdKey}
              className="px-3 py-1.5 rounded-lg bg-amber-500 text-black font-bold text-[11px] shrink-0"
            >
              {isAr ? "حفظ" : "Save"}
            </button>
          </div>
        </div>
      )}

      {/* Bot Mode Toggle: Normal vs Binary */}
      <div className="grid grid-cols-2 gap-1.5 bg-secondary/60 p-1 rounded-xl border border-border text-[11px] font-bold">
        <button
          type="button"
          onClick={() => setBotMode("normal")}
          className={cn(
            "py-1.5 rounded-lg transition",
            botMode === "normal" ? "bg-primary text-primary-foreground" : "text-muted-foreground",
          )}
        >
          {isAr ? "بوت عادي (لوت)" : "Normal Bot (Lot)"}
        </button>
        <button
          type="button"
          onClick={() => setBotMode("binary")}
          className={cn(
            "py-1.5 rounded-lg transition",
            botMode === "binary" ? "bg-amber-500 text-black" : "text-muted-foreground",
          )}
        >
          {isAr ? `بوت بيناري (${payoutPct}%)` : `Binary Bot (${payoutPct}%)`}
        </button>
      </div>

      {/* Binary Stake & Expiry options when Binary mode is selected */}
      {botMode === "binary" && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5 space-y-2">
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-amber-200">
              {isAr ? "مبلغ الصفقة الواحدة ($)" : "Stake per trade ($)"}
            </div>
            <div className="flex flex-wrap gap-1">
              {[10, 25, 50, 100, 250].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setBinaryAmount(amt)}
                  className={cn(
                    "px-2.5 py-1 rounded-lg font-mono text-[11px] font-bold border",
                    binaryAmount === amt
                      ? "bg-amber-400 text-black border-amber-400"
                      : "bg-background border-border text-muted-foreground",
                  )}
                >
                  ${amt}
                </button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-amber-200">
              {isAr ? "مدة انتهاء صفقة البوت" : "Bot trade expiry duration"}
            </div>
            <div className="flex flex-wrap gap-1">
              {BINARY_EXPIRIES.map((exp) => (
                <button
                  key={exp.ms}
                  type="button"
                  onClick={() => setBinaryExpiryMs(exp.ms)}
                  className={cn(
                    "px-2 py-0.5 rounded-lg font-mono text-[10px] font-bold border",
                    binaryExpiryMs === exp.ms
                      ? "bg-amber-400 text-black border-amber-400"
                      : "bg-background border-border text-muted-foreground",
                  )}
                >
                  {exp.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Step 0: Symbol Picker */}
      <div className="rounded-xl border border-border bg-secondary/30 p-2.5 space-y-2">
        <div className="font-semibold text-[11px] text-muted-foreground">
          {isAr ? "1) اختر العملة للبوت" : "1) Choose Symbol for Bot"}
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={symbolQuery}
            onChange={(e) => setSymbolQuery(e.target.value)}
            placeholder={isAr ? "ابحث: BTC, ذهب, EURUSD..." : "Search: BTC, Gold, EURUSD..."}
            className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-background border border-border text-[11px]"
          />
          <span className="px-2.5 py-1.5 rounded-lg bg-primary/20 text-primary font-mono font-bold text-[11px] shrink-0">
            {symbol}
          </span>
        </div>
        <div className="flex flex-wrap gap-1 max-h-28 overflow-y-auto">
          {filteredSymbols.map((s) => (
            <button
              key={s.name}
              type="button"
              onClick={() => {
                setSymbol(s.name);
                onJumpToBot(s.name, customTf);
              }}
              className={cn(
                "px-2 py-0.5 rounded font-mono text-[10px] border",
                s.name === symbol
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-background border-border hover:bg-secondary",
              )}
            >
              {s.name}
            </button>
          ))}
        </div>
      </div>

      {/* Step 1: Bot Level (auto-switches timeframe) */}
      <div className="rounded-xl border border-border bg-secondary/30 p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[11px] text-muted-foreground">
            {isAr ? "2) اختر مستوى البوت (يفتح الفريم تلقائياً)" : "2) Bot Level (auto-opens timeframe)"}
          </span>
          <div className="flex gap-1">
            {levelSpec.timeframes.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => {
                  setCustomTf(tf);
                  onJumpToBot(symbol, tf);
                }}
                className={cn(
                  "px-2 py-0.5 rounded font-mono text-[10px] border",
                  tf === customTf
                    ? "bg-primary text-primary-foreground border-primary"
                    : "bg-background border-border",
                )}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {(Object.keys(BOT_LEVELS) as BotLevel[]).map((lv) => {
            const spec = BOT_LEVELS[lv];
            const active = level === lv;
            return (
              <button
                key={lv}
                type="button"
                onClick={() => handleSelectLevel(lv)}
                className={cn(
                  "flex items-center justify-between rounded-lg border px-2.5 py-2 text-start transition",
                  active
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border bg-background/60 text-muted-foreground hover:bg-secondary",
                )}
              >
                <div>
                  <div className="font-bold text-[11px]">
                    {spec.emoji} {isAr ? spec.labelAr : spec.labelEn}
                  </div>
                  <div className="text-[10px] opacity-80">{isAr ? spec.descAr : spec.descEn}</div>
                </div>
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-secondary">
                  {spec.defaultTimeframe}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Step 2: Strategy */}
      <div className="rounded-xl border border-border bg-secondary/30 p-2.5 space-y-1.5">
        <div className="font-semibold text-[11px] text-muted-foreground">
          {isAr ? "3) اختر الاستراتيجية" : "3) Choose Strategy"}
        </div>
        {(Object.keys(BOT_STRATEGIES) as BotStrategy[]).map((st) => {
          const spec = BOT_STRATEGIES[st];
          const active = strategy === st;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setStrategy(st)}
              className={cn(
                "w-full rounded-lg border px-2.5 py-2 text-start transition",
                active
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border bg-background/60 text-muted-foreground hover:bg-secondary",
              )}
            >
              <div className="font-bold text-[11px]">{isAr ? spec.labelAr : spec.labelEn}</div>
              <div className="text-[10px] opacity-80">{isAr ? spec.descAr : spec.descEn}</div>
            </button>
          );
        })}
      </div>

      {/* Step 3: Plan */}
      <div className="rounded-xl border border-border bg-secondary/30 p-2.5 space-y-1.5">
        <div className="font-semibold text-[11px] text-muted-foreground">
          {isAr ? "4) اختر خطة العمل" : "4) Choose Execution Plan"}
        </div>
        <div className="grid grid-cols-1 gap-1.5">
          {(Object.keys(BOT_PLANS) as BotPlan[]).map((pl) => {
            const spec = BOT_PLANS[pl];
            const active = plan === pl;
            return (
              <button
                key={pl}
                type="button"
                onClick={() => setPlan(pl)}
                className={cn(
                  "rounded-lg border px-2.5 py-2 text-start transition",
                  active
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border bg-background/60 text-muted-foreground hover:bg-secondary",
                )}
              >
                <div className="font-bold text-[11px]">
                  {spec.badge} {isAr ? spec.labelAr : spec.labelEn}
                </div>
                <div className="text-[10px] opacity-80">{isAr ? spec.descAr : spec.descEn}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Add & Start Bot Button */}
      <button
        type="button"
        onClick={handleCreateBot}
        className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-primary text-primary-foreground font-bold text-xs active:scale-[0.98] transition"
      >
        <Plus className="h-4 w-4" />
        {isAr
          ? `إضافة وتشغيل البوت على ${symbol} (${customTf})`
          : `Add & Start Bot on ${symbol} (${customTf})`}
      </button>

      {/* Active Bots List */}
      <div className="space-y-1.5 pt-1">
        <div className="font-bold text-[11px] text-muted-foreground">
          {isAr ? `البوتات النشطة (${bots.length})` : `Active Bots (${bots.length})`}
        </div>
        {bots.length === 0 ? (
          <div className="text-center py-3 text-[11px] text-muted-foreground border border-dashed border-border rounded-xl">
            {isAr
              ? "لا توجد بوتات مضافة بعد — اختر عملة وأضف أول بوت!"
              : "No bots yet — choose a symbol and add your first bot!"}
          </div>
        ) : (
          bots.map((b) => {
            const lv = BOT_LEVELS[b.level];
            const st = BOT_STRATEGIES[b.strategy];
            const pl = BOT_PLANS[b.plan];
            return (
              <div
                key={b.id}
                className="rounded-xl border border-border bg-card p-2.5 flex items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-mono font-bold text-foreground">{b.symbol}</span>
                    <span className="px-1.5 py-0.5 rounded bg-secondary font-mono text-[10px]">
                      {b.timeframe}
                    </span>
                    {b.mode === "binary" && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold text-[10px]">
                        {isAr ? "بيناري" : "BIN"} {formatDurationLabel(b.binaryExpiryMs ?? 60_000)}
                      </span>
                    )}
                    <span className="text-[10px]">
                      {lv.emoji} {pl.badge}
                    </span>
                  </div>
                  <div className="text-[10px] text-muted-foreground truncate">
                    {isAr ? st.labelAr : st.labelEn} •{" "}
                    {b.mode === "binary"
                      ? `$${b.binaryAmount ?? 50}`
                      : `${b.lotSize} ${isAr ? "لوت" : "lot"}`}
                  </div>
                  {(b.lastReasonAr || b.lastReasonEn) && (
                    <div className="text-[10px] text-primary/90 truncate mt-0.5">
                      {isAr ? b.lastReasonAr : b.lastReasonEn}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onJumpToBot(b.symbol, b.timeframe)}
                    title={isAr ? "فتح الشارت" : "Open chart"}
                    className="p-1.5 rounded-lg bg-secondary hover:bg-secondary/80"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleBot(b.id)}
                    title={b.enabled ? (isAr ? "إيقاف" : "Pause") : (isAr ? "تشغيل" : "Resume")}
                    className={cn(
                      "p-1.5 rounded-lg",
                      b.enabled
                        ? "bg-emerald-500/20 text-emerald-400"
                        : "bg-secondary text-muted-foreground",
                    )}
                  >
                    {b.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBot(b.id)}
                    title={isAr ? "حذف" : "Delete"}
                    className="p-1.5 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Recent Bot Log */}
      {logs.length > 0 && (
        <div className="space-y-1 pt-1">
          <div className="font-bold text-[11px] text-muted-foreground flex items-center gap-1">
            <Clock className="h-3 w-3" />
            {isAr ? "سجل قرارات البوت" : "Bot Decision Log"}
          </div>
          <div className="space-y-1 max-h-32 overflow-y-auto">
            {logs.slice(0, 15).map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-secondary/40 text-[10px]"
              >
                <span className="font-mono font-bold text-primary shrink-0">{entry.symbol}</span>
                <span className="flex-1 truncate text-muted-foreground">
                  {isAr ? entry.messageAr : entry.messageEn}
                </span>
                <span
                  className={cn(
                    "font-bold shrink-0",
                    entry.action === "BUY"
                      ? "text-emerald-400"
                      : entry.action === "SELL"
                        ? "text-red-400"
                        : "text-amber-300",
                  )}
                >
                  {entry.action}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
