import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { safeStorage } from "../lib/safe-storage.ts";

export type AppLang = "ar" | "en";

const STORAGE_KEY = "opencharts_lang";

const AR_DICT: Record<string, string> = {
  // General & Loading
  "Loading…": "جاري التحميل…",
  "ON": "مفعّل",
  "OFF": "معطّل",
  "All": "الكل",
  "Search...": "بحث...",
  "Search symbols...": "ابحث عن عملة أو رمز...",
  "No symbols found": "لا توجد رموز",
  "Clear All": "مسح الكل",
  "Close": "إغلاق",
  "Cancel": "إلغاء",
  "Save": "حفظ",
  "Apply": "تطبيق",
  "Reset": "إعادة ضبط",
  "Delete": "حذف",
  "Edit": "تعديل",
  "Confirm": "تأكيد",
  "Other": "أخرى",

  // Toolbar
  "Indicators": "المؤشرات",
  "Plugins": "الإضافات",
  "Drawing Tools": "أدوات الرسم",
  "Replay": "إعادة التشغيل",
  "Order": "أمر",
  "Order Panel": "لوحة الأوامر",
  "Watchlist": "قائمة المراقبة",
  "DOM": "عمق السوق",
  "Depth of Market": "عمق السوق",
  "News": "الأخبار",
  "Analysis": "التحليل",
  "Templates": "القوالب",
  "Settings": "الإعدادات",
  "Toggle Right Panel": "إظهار/إخفاء اللوحة الجانبية",
  "Magnet: strong": "مغناطيس: قوي",
  "Magnet: weak": "مغناطيس: ضعيف",
  "Magnet: off": "مغناطيس: إيقاف",
  "Stay in drawing mode": "البقاء في وضع الرسم",
  "Clear all drawings": "مسح كل الرسومات",
  "Clear Drawings": "مسح الرسومات",

  // Drawing Tools
  "Trend Line": "خط اتجاه",
  "Horizontal Line": "خط أفقي",
  "Vertical Line": "خط رأسي",
  "Ray": "شعاع",
  "Extended Line": "خط ممتد",
  "Parallel Channel": "قناة متوازية",
  "Fib Retracement": "تصحيح فيبوناتشي",
  "Fib Extension": "امتداد فيبوناتشي",
  "Rectangle": "مستطيل",
  "Ellipse": "بيضاوي",
  "Triangle": "مثلث",
  "Arrow": "سهم",
  "Text": "نص",
  "Measure": "قياس",
  "Long Position": "صفقة شراء (Long)",
  "Short Position": "صفقة بيع (Short)",

  // Order Panel
  "Buy": "شراء",
  "Sell": "بيع",
  "BUY": "شراء",
  "SELL": "بيع",
  "Market": "سوق",
  "Limit": "محدد",
  "Stop": "إيقاف",
  "Volume (Lots)": "الحجم (لوت)",
  "Quantity": "الكمية",
  "Price": "السعر",
  "Stop Price": "سعر الإيقاف",
  "Take Profit": "جني الأرباح (TP)",
  "Stop Loss": "وقف الخسارة (SL)",
  "One-Click": "نقرة واحدة",
  "One-Click Trading": "تداول بنقرة واحدة",
  "Place Order": "تنفيذ الأمر",
  "Place Buy Order": "تنفيذ شراء",
  "Place Sell Order": "تنفيذ بيع",
  "Est. Margin": "الهامش المتوقع",
  "Balance": "الرصيد",
  "Equity": "السيولة",
  "Spread": "السبريد",
  "Bid": "شراء",
  "Ask": "بيع",
  "Live Feed": "بث حي",
  "Disconnected": "غير متصل",
  "Demo Mode": "وضع تجريبي",
  "No Data Feed": "لا يوجد بث بيانات",
  "No Account": "لا يوجد حساب",
  "Invalid Quantity": "كمية غير صالحة",
  "Missing Price": "السعر مطلوب",
  "Order Placed": "تم تنفيذ الأمر",
  "Order Failed": "فشل الأمر",
  "Order Cancelled": "تم إلغاء الأمر",
  "Cancel Failed": "فشل الإلغاء",

  // Bottom Panel Tabs & Tables
  "Positions": "الصفقات",
  "Orders": "الأوامر",
  "History": "السجل",
  "Journal": "اليوميات",
  "Calendar": "التقويم",
  "Close All": "إغلاق الكل",
  "No open positions": "لا توجد صفقات مفتوحة",
  "No pending orders": "لا توجد أوامر معلقة",
  "No trade history": "لا يوجد سجل صفقات",
  "Symbol": "الرمز",
  "Side": "النوع",
  "Size": "الحجم",
  "Entry": "الدخول",
  "Current": "الحالي",
  "SL": "إيقاف",
  "TP": "هدف",
  "P&L": "الربح/الخسارة",
  "PnL": "الربح/الخسارة",
  "Actions": "إجراءات",
  "Type": "النوع",
  "Status": "الحالة",
  "Time": "الوقت",
  "Modify": "تعديل",
  "Exit": "الخروج",
  "Fee": "الرسوم",

  // Categories
  "CRYPTO": "كريبتو",
  "FOREX": "فوركس",
  "METALS": "معادن",
  "INDICES": "مؤشرات",
  "COMMODITIES": "سلع",
  "STOCKS": "أسهم",
};

interface LanguageContextValue {
  lang: AppLang;
  isRtl: boolean;
  setLang: (lang: AppLang) => void;
  toggleLang: () => void;
  t: (english: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "ar",
  isRtl: true,
  setLang: () => {},
  toggleLang: () => {},
  t: (english) => AR_DICT[english] ?? english,
});

function readInitialLang(): AppLang {
  const saved = safeStorage.getItem(STORAGE_KEY);
  if (saved === "en" || saved === "ar") return saved;
  return "ar";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLang>(readInitialLang);

  const setLang = useCallback((next: AppLang) => {
    setLangState(next);
    safeStorage.setItem(STORAGE_KEY, next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => {
      const next: AppLang = prev === "ar" ? "en" : "ar";
      safeStorage.setItem(STORAGE_KEY, next);
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.title =
      lang === "ar"
        ? "OpenCharts — منصة تداول ورسوم بيانية (بث Binance الحي)"
        : "OpenCharts — Live Binance Trading Terminal";
  }, [lang]);

  const t = useCallback(
    (english: string) => (lang === "ar" ? (AR_DICT[english] ?? english) : english),
    [lang],
  );

  const value = useMemo(
    () => ({ lang, isRtl: lang === "ar", setLang, toggleLang, t }),
    [lang, setLang, toggleLang, t],
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}

export function LanguageToggleButton({ className = "" }: { className?: string }) {
  const { lang, toggleLang } = useLanguage();
  return (
    <button
      type="button"
      onClick={toggleLang}
      title={lang === "ar" ? "Switch to English" : "التبديل إلى العربية"}
      className={
        "px-2 py-1 rounded text-[11px] font-bold border border-border bg-secondary/80 hover:bg-secondary text-foreground whitespace-nowrap shrink-0 " +
        className
      }
    >
      {lang === "ar" ? "EN" : "عربي"}
    </button>
  );
}
