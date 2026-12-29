import { useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Bot,
  Clock,
  Copy,
  FileJson,
  KeyRound,
  Pause,
  Play,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useLanguage } from "../i18n/index.tsx";
import {
  BOT_LEVELS,
  BOT_STRATEGIES,
  type BotInstance,
  type BotLogEntry,
  type BotTimeframe,
} from "../lib/trading-bot/engine.ts";
import { exportBotToJson, parseAndValidateBotJson } from "../lib/trading-bot/customRules.ts";
import { formatDurationLabel, type TradingMode } from "../services/demo/binaryEngine.ts";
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
  onUpdateBot: (botId: string, patch: Partial<BotInstance>) => void;
  onDeleteBot: (botId: string) => void;
  onJumpToBot: (symbol: string, timeframe: BotTimeframe) => void;
}

export function TradingBotPanel({
  symbols,
  selectedSymbol,
  bots,
  logs,
  onAddBot,
  onToggleBot,
  onUpdateBot,
  onDeleteBot,
  onJumpToBot,
}: TradingBotPanelProps) {
  const { lang } = useLanguage();
  const isAr = lang === "ar";

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [tdKey, setTdKey] = useState(() => getTwelveDataApiKey());
  const [draftAmounts, setDraftAmounts] = useState<Record<string, string>>({});
  const [symbolPickerBotId, setSymbolPickerBotId] = useState<string | null>(null);
  const [symbolQuery, setSymbolQuery] = useState("");

  const filteredSymbols = useMemo(() => {
    const q = symbolQuery.trim().toLowerCase();
    if (!q) return symbols.slice(0, 60);
    return symbols
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.displayName ?? "").toLowerCase().includes(q) ||
          (s.category ?? "").toLowerCase().includes(q),
      )
      .slice(0, 60);
  }, [symbols, symbolQuery]);

  const importFromRawText = (raw: string) => {
    try {
      const imported = parseAndValidateBotJson(raw, selectedSymbol);
      for (const bot of imported) {
        onAddBot(bot);
      }
      setPasteText("");
      setShowPasteBox(false);
      toast.success(
        isAr ? "تم استيراد البوت بنجاح" : "Bot Imported",
        isAr
          ? `تمت إضافة ${imported.length} بوت — اضبط المبلغ والعملة ثم اضغط تشغيل`
          : `Added ${imported.length} bot(s) — set symbol/amount and press Play`,
      );
    } catch (err) {
      toast.error(
        isAr ? "ملف البوت غير صالح" : "Invalid Bot JSON",
        err instanceof Error ? err.message : "",
      );
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === "string" ? reader.result : "";
      importFromRawText(content);
    };
    reader.onerror = () => {
      toast.error(isAr ? "تعذر قراءة الملف" : "Could not read file", "");
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const handleCopyExport = async (bot: BotInstance) => {
    const json = exportBotToJson(bot);
    try {
      await navigator.clipboard.writeText(json);
      toast.success(
        isAr ? "تم نسخ كود البوت" : "Bot JSON Copied",
        bot.name ?? bot.symbol,
      );
    } catch {
      setShowPasteBox(true);
      setPasteText(json);
      toast.info(
        isAr ? "تم فتح الكود بالأسفل" : "Opened JSON below",
        isAr ? "انسخه يدوياً" : "Copy it manually",
      );
    }
  };

  const handleSaveTdKey = () => {
    setTwelveDataApiKey(tdKey);
    toast.success(
      isAr ? "تم حفظ المفتاح" : "API Key Saved",
      isAr ? "بيانات الفوركس والمعادن جاهزة الآن" : "Forex & Metals feed is ready",
    );
    setShowApiKey(false);
  };

  return (
    <div className="p-3 pb-6 space-y-3 text-xs">
      {/* Header + API Key Toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-sm text-foreground min-w-0">
          <Bot className="h-4 w-4 text-primary shrink-0" />
          <span className="truncate">{isAr ? "مركز بوتات التداول" : "Trading Bots Hub"}</span>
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
              : "Enter your free Twelve Data API key for live Forex, Gold & Silver (stored locally):"}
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

      {/* Clean Upload / Import Hub */}
      <div className="rounded-2xl border border-dashed border-primary/50 bg-primary/5 p-3 space-y-2.5">
        <div className="space-y-0.5">
          <div className="font-bold text-xs text-foreground">
            {isAr ? "رفع واستيراد بوت جديد" : "Import / Upload New Bot"}
          </div>
          <div className="text-[11px] text-muted-foreground">
            {isAr
              ? "ارفع ملف البوت (.json) اللي صممناه سوا، أو الصق الكود بتاعه هنا وهيتضاف باسمه فوراً."
              : "Upload a custom bot (.json) file or paste its JSON code to add it instantly."}
          </div>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json,text/plain"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-primary text-primary-foreground font-bold text-xs active:scale-[0.98] transition"
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span>{isAr ? "رفع ملف .json" : "Upload .json"}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className="flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-secondary border border-border text-foreground font-bold text-xs active:scale-[0.98] transition"
          >
            <FileJson className="h-4 w-4 shrink-0 text-amber-400" />
            <span>{isAr ? "لصق كود بوت" : "Paste JSON"}</span>
          </button>
        </div>

        {showPasteBox && (
          <div className="space-y-2 pt-1">
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={6}
              dir="ltr"
              placeholder={'{\n  "name": "My Bot",\n  "mode": "binary",\n  "timeframe": "1m",\n  "binaryAmount": 50,\n  "binaryExpiryMs": 60000,\n  "rules": [...]\n}'}
              className="w-full p-2.5 rounded-xl bg-background border border-border font-mono text-[11px] outline-none"
            />
            <button
              type="button"
              onClick={() => importFromRawText(pasteText)}
              disabled={!pasteText.trim()}
              className="w-full py-2 rounded-xl bg-[#0ecb81] text-black font-extrabold text-xs active:scale-[0.98] disabled:opacity-50"
            >
              {isAr ? "استيراد البوت الآن" : "Import Bot Now"}
            </button>
          </div>
        )}
      </div>

      {/* Uploaded / Active Bots List */}
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between px-0.5">
          <span className="font-bold text-xs text-muted-foreground">
            {isAr ? `البوتات المضافة (${bots.length})` : `Installed Bots (${bots.length})`}
          </span>
        </div>

        {bots.length === 0 ? (
          <div className="text-center py-8 px-4 text-xs text-muted-foreground border border-dashed border-border rounded-2xl space-y-1">
            <div>{isAr ? "لا توجد بوتات مرفوعة بعد." : "No bots installed yet."}</div>
            <div className="text-[11px] opacity-80">
              {isAr
                ? "صمّم البوت معايا في الشات وارفع ملفه أو الصق كوده فوق!"
                : "Design a bot in chat and upload/paste its JSON above!"}
            </div>
          </div>
        ) : (
          bots.map((b) => {
            const isBinary = b.mode === "binary";
            const lv = BOT_LEVELS[b.level];
            const st = BOT_STRATEGIES[b.strategy];
            const title = b.name?.trim() || (isAr ? st.labelAr : st.labelEn);
            const hasCustomRules = Boolean(b.customRules && b.customRules.length > 0);
            return (
              <div
                key={b.id}
                className={cn(
                  "rounded-2xl border p-3 space-y-2.5 bg-card",
                  b.enabled ? "border-emerald-500/45" : "border-border",
                )}
              >
                {/* Top Row: Name + Mode Badge + Actions */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-sm text-foreground truncate">{title}</span>
                      <span
                        className={cn(
                          "px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0",
                          isBinary
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-primary/20 text-primary",
                        )}
                      >
                        {isBinary
                          ? isAr
                            ? `بيناري ${formatDurationLabel(b.binaryExpiryMs ?? 60_000)}`
                            : `BIN ${formatDurationLabel(b.binaryExpiryMs ?? 60_000)}`
                          : isAr ? "عادي" : "NORMAL"}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-secondary font-mono text-[10px] shrink-0">
                        {b.timeframe}
                      </span>
                    </div>
                    {b.description ? (
                      <div className="text-[11px] text-muted-foreground leading-snug">
                        {b.description}
                      </div>
                    ) : (
                      <div className="text-[10px] text-muted-foreground">
                        {lv.emoji} {hasCustomRules
                          ? isAr
                            ? `${b.customRules!.length} شروط مخصصة (${b.customLogic ?? "ALL"})`
                            : `${b.customRules!.length} custom rules (${b.customLogic ?? "ALL"})`
                          : isAr ? st.labelAr : st.labelEn}
                      </div>
                    )}
                    {isBinary && b.management && (
                      <div className="flex items-center gap-1 flex-wrap pt-0.5">
                        {b.management.earlyCashOutProfitPct ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 text-[9px] font-bold">
                            {isAr ? `بيع +${b.management.earlyCashOutProfitPct}%` : `CashOut +${b.management.earlyCashOutProfitPct}%`}
                          </span>
                        ) : null}
                        {b.management.rolloverOnLoss ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[9px] font-bold">
                            {isAr ? `تمديد ×${b.management.maxRollovers ?? 2}` : `Roll ×${b.management.maxRollovers ?? 2}`}
                          </span>
                        ) : null}
                        {b.management.doubleUpOnLoss ? (
                          <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[9px] font-bold">
                            {isAr ? `تعزيز ×${b.management.maxDoubleUps ?? 1}` : `2x ×${b.management.maxDoubleUps ?? 1}`}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleBot(b.id)}
                      title={b.enabled ? (isAr ? "إيقاف" : "Pause") : (isAr ? "تشغيل" : "Start")}
                      className={cn(
                        "p-2 rounded-xl transition active:scale-95",
                        b.enabled
                          ? "bg-emerald-500 text-black"
                          : "bg-secondary text-foreground border border-border",
                      )}
                    >
                      {b.enabled ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => onJumpToBot(b.symbol, b.timeframe)}
                      title={isAr ? "فتح الشارت" : "Open chart"}
                      className="p-2 rounded-xl bg-secondary border border-border"
                    >
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline Controls: Symbol Picker + Exact Stake/Lot Input + Export/Delete */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSymbolQuery("");
                      setSymbolPickerBotId(b.id);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-background border border-border font-mono font-bold text-[11px] shrink-0 active:scale-95"
                  >
                    {b.symbol}
                  </button>

                  <div className="flex-1 flex items-center gap-1 min-w-0 bg-background border border-border rounded-xl px-2 py-1">
                    <span className="text-[10px] text-muted-foreground shrink-0">
                      {isBinary ? (isAr ? "الصفقة $" : "$") : (isAr ? "لوت" : "Lot")}
                    </span>
                    <input
                      type="number"
                      inputMode="decimal"
                      min={isBinary ? 1 : 0.01}
                      step={isBinary ? 1 : 0.01}
                      value={draftAmounts[b.id] ?? String(isBinary ? (b.binaryAmount ?? 50) : b.lotSize)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDraftAmounts((prev) => ({ ...prev, [b.id]: raw }));
                        const val = parseFloat(raw);
                        if (!Number.isFinite(val) || val <= 0) return;
                        if (isBinary) {
                          onUpdateBot(b.id, { binaryAmount: Math.round(val * 100) / 100 });
                        } else {
                          onUpdateBot(b.id, { lotSize: val });
                        }
                      }}
                      onBlur={() => {
                        setDraftAmounts((prev) => {
                          if (!(b.id in prev)) return prev;
                          const next = { ...prev };
                          delete next[b.id];
                          return next;
                        });
                      }}
                      className="w-full min-w-0 bg-transparent font-mono font-bold text-xs outline-none text-center tabular-nums"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyExport(b)}
                    title={isAr ? "نسخ كود البوت" : "Copy JSON"}
                    className="p-1.5 rounded-xl bg-secondary border border-border text-muted-foreground hover:text-foreground shrink-0"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteBot(b.id)}
                    title={isAr ? "حذف" : "Delete"}
                    className="p-1.5 rounded-xl bg-red-500/15 text-red-400 shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                {(b.lastReasonAr || b.lastReasonEn) && (
                  <div className="text-[10px] text-emerald-400/90 truncate pt-0.5">
                    {isAr ? b.lastReasonAr : b.lastReasonEn}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Recent Bot Log */}
      {logs.length > 0 && (
        <div className="space-y-1.5 pt-1">
          <div className="font-bold text-[11px] text-muted-foreground flex items-center gap-1">
            <Clock className="h-3 w-3" />
            {isAr ? "سجل قرارات البوت" : "Bot Decision Log"}
          </div>
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {logs.slice(0, 20).map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg bg-secondary/40 text-[10px]"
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

      {/* Symbol Picker Modal for any Bot Card */}
      {symbolPickerBotId && (
        <div
          className="fixed inset-0 z-[120] bg-black/75 flex items-end sm:items-center justify-center p-3"
          onClick={() => setSymbolPickerBotId(null)}
        >
          <div
            className="w-full max-w-sm max-h-[70vh] rounded-3xl bg-[#131722] border border-border p-4 flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-sm">
                {isAr ? "اختر عملة البوت" : "Select Bot Symbol"}
              </span>
              <button
                type="button"
                onClick={() => setSymbolPickerBotId(null)}
                className="p-1 rounded-lg bg-secondary"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              autoFocus
              value={symbolQuery}
              onChange={(e) => setSymbolQuery(e.target.value)}
              placeholder={isAr ? "ابحث: BTC, ذهب, EURUSD..." : "Search: BTC, Gold, EURUSD..."}
              className="w-full px-3 py-2 rounded-xl bg-background border border-border text-xs outline-none"
            />
            <div className="flex-1 overflow-y-auto divide-y divide-border/40">
              {filteredSymbols.map((s) => (
                <button
                  key={s.name}
                  type="button"
                  onClick={() => {
                    onUpdateBot(symbolPickerBotId, { symbol: s.name });
                    setSymbolPickerBotId(null);
                  }}
                  className="w-full flex items-center justify-between py-2.5 px-1 text-start active:bg-secondary/60"
                >
                  <div>
                    <div className="font-mono font-bold text-xs">{s.name}</div>
                    {s.displayName && (
                      <div className="text-[10px] text-muted-foreground">{s.displayName}</div>
                    )}
                  </div>
                  <span className="text-[10px] text-muted-foreground">{s.category}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
