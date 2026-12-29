import { useCallback, useEffect, useRef, useState } from "react";
import { MobileOption1Shell } from "../components/MobileOption1Shell.tsx";
import { TradingBotPanel } from "../components/TradingBotPanel.tsx";
import { NewsFeed as MarketNewsFeed } from "../components/TradingPowerFeatures.tsx";
import { TradingViewTechnicalAnalysis } from "../components/TradingViewWidgets.tsx";
import { INDICATOR_REGISTRY, type IndicatorType } from "../lib/indicators.ts";
import { useTradingBotRunner } from "../lib/trading-bot/useTradingBotRunner.ts";
import { safeStorage } from "../lib/safe-storage.ts";
import type { PlaceOrderInput } from "../services/schemas.ts";
import { updateChartPreferences } from "../hooks/useChartPreferences.ts";
import { useCloseAllPositions, useClosePosition } from "../services/queries.ts";
import { getLastPrice } from "../services/demo/engine.ts";
import {
  getBinaryClosedTrades,
  getBinaryOpenTrades,
  getTradingMode,
  setTradingMode,
  settleExpiredBinaryTrades,
  subscribeBinary,
  type BinaryClosedTrade,
  type BinaryTrade,
  type TradingMode,
} from "../services/demo/binaryEngine.ts";
import { toast } from "../services/toast.ts";
import { useTradingStore } from "../services/store.tsx";
import { useTerminal } from "../terminal/use-terminal.ts";
import { BottomPanel } from "./trading/BottomPanel.tsx";
import { ChartPanel } from "./trading/ChartPanel.tsx";
import { ChartToolbar } from "./trading/ChartToolbar.tsx";
import { REPLAY_ENABLED } from "./trading/constants.ts";
import { DOMPanel } from "./trading/DOMPanel.tsx";
import { MarketClosedBanner } from "./trading/MarketClosedBanner.tsx";
import { OrderPanel } from "./trading/OrderPanel.tsx";
import { ReplayScrubber } from "./trading/ReplayScrubber.tsx";
import { WatchlistPanel } from "./trading/WatchlistPanel.tsx";

/**
 * The default terminal layout.
 *
 * All shared state comes from `<TerminalProvider>` (see src/terminal/context)
 * — this component only arranges the panels and owns the layout: panel sizes,
 * which tab is open, what is visible. Applications that want a different
 * arrangement compose the panels from `src/terminal/panels.tsx` instead of
 * modifying this file.
 */

export function TradingPage() {
  // Shared terminal state lives in <TerminalProvider>; this component is the
  // default layout on top of it. Panel sizes, tab selection and visibility are
  // layout concerns, so they stay here.
  const {
    selectedSymbol,
    setSelectedSymbol,
    symbols,
    symbolInfo,
    pipDigits,
    tick,
    isDark,
    timeframe,
    setTimeframe: handleTimeframeChange,
    candles,
    liveCandle,
    replayCandles,
    replayTradeEvents,
    isReplaying,
    chartPrefs,
    activeIndicators,
    toggleIndicator,
    clearIndicators: handleClearIndicators,
    activePlugins,
    togglePlugin: handleTogglePlugin,
    setPlugins: handleSetPlugins,
    cycleMagnetMode,
    drawingTool,
    setDrawingTool,
    drawings,
    addDrawing,
    updateDrawing,
    removeDrawing,
    clearDrawings,
    undoDrawing,
    redoDrawing,
    activeAccountId,
    account,
    positions,
    orders,
    positionPnl,
    chartPositions,
    chartOrders,
    isFeedConnected,
    oneClick,
    toggleOneClick,
    soundMuted,
    toggleSoundMute,
    onOrderSuccess,
    requestOrderConfirmation: setConfirmOrder,
    submitOrderDirect,
    quickOrder: handleQuickOrder,
    modifyPositionLevels: handleChartModifyPosition,
    editPosition: setModifyingPosition,
    editOrder: setModifyingOrder,
    journalEntries,
    journalLoading,
    createJournal,
    updateJournal,
    deleteJournal,
  } = useTerminal();

  // ── Layout state ──
  const [showIndicatorMenu, setShowIndicatorMenu] = useState(false);
  const [bottomTab, setBottomTab] = useState<
    "positions" | "orders" | "history" | "journal" | "calendar" | "news"
  >("positions");
  const [rightPanel, setRightPanel] = useState<
    "order" | "dom" | "watchlist" | "news" | "tv-analysis"
  >("order");
  const [showRightPanel, setShowRightPanel] = useState(true);
  const [showMobileTools, setShowMobileTools] = useState(false);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(min-width: 768px)").matches : true,
  );
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const [closingPositionId, setClosingPositionId] = useState<string | null>(null);
  const closePosition = useClosePosition();
  const closeAllPositions = useCloseAllPositions();

  const handleMobileClosePosition = useCallback(
    (positionId: string) => {
      if (!activeAccountId) return;
      setClosingPositionId(positionId);
      closePosition.mutate(
        { positionId, accountId: activeAccountId },
        {
          onSuccess: () => toast.success("Position Closed", "تم إغلاق الصفقة"),
          onError: () => toast.error("Close Failed", "تعذر إغلاق الصفقة"),
          onSettled: () => setClosingPositionId(null),
        },
      );
    },
    [activeAccountId, closePosition],
  );

  const handleMobileCloseAll = useCallback(() => {
    if (!activeAccountId) return;
    closeAllPositions.mutate(activeAccountId, {
      onSuccess: () => toast.success("All Closed", "تم إغلاق جميع الصفقات"),
      onError: () => toast.error("Close Failed", "تعذر إغلاق الصفقات"),
    });
  }, [activeAccountId, closeAllPositions]);

  const { bots, logs: botLogs, addBot, toggleBot, updateBot, deleteBot } = useTradingBotRunner({
    accountId: activeAccountId,
    positions: positions || [],
    onPlaceOrder: (order) => submitOrderDirect(order as PlaceOrderInput),
    onClosePosition: handleMobileClosePosition,
  });

  const handleJumpToBot = useCallback(
    (sym: string, tf: typeof timeframe) => {
      setSelectedSymbol(sym);
      handleTimeframeChange(tf);
    },
    [setSelectedSymbol, handleTimeframeChange],
  );

  // ── Vertical resize: chart vs bottom panel ──
  const [bottomPanelHeight, setBottomPanelHeight] = useState(() => {
    const saved = safeStorage.getItem("bottomPanelHeight");
    return saved ? parseInt(saved, 10) : 220;
  });
  const resizingRef = useRef(false);
  const resizeStartY = useRef(0);
  const resizeStartH = useRef(0);

  const handleResizeStart = useCallback(
    (e: React.MouseEvent | React.TouchEvent) => {
      e.preventDefault();
      resizingRef.current = true;
      const clientY = "touches" in e ? e.touches[0]!.clientY : e.clientY;
      resizeStartY.current = clientY;
      resizeStartH.current = bottomPanelHeight;

      const onMove = (ev: MouseEvent | TouchEvent) => {
        if (!resizingRef.current) return;
        const y = "touches" in ev ? ev.touches[0]!.clientY : (ev as MouseEvent).clientY;
        const delta = resizeStartY.current - y;
        const newH = Math.max(100, Math.min(600, resizeStartH.current + delta));
        setBottomPanelHeight(newH);
      };
      const onUp = () => {
        resizingRef.current = false;
        setBottomPanelHeight((h) => {
          safeStorage.setItem("bottomPanelHeight", String(h));
          return h;
        });
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        window.removeEventListener("touchmove", onMove);
        window.removeEventListener("touchend", onUp);
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      window.addEventListener("touchmove", onMove, { passive: false });
      window.addEventListener("touchend", onUp);
    },
    [bottomPanelHeight],
  );

  // Loading a chart template swaps the whole indicator list; the toolbar's
  // own menu toggles one at a time.
  const setIndicators = useCallback(
    (next: IndicatorType[]) => {
      for (const type of next) if (!activeIndicators.includes(type)) toggleIndicator(type);
      for (const type of activeIndicators) if (!next.includes(type)) toggleIndicator(type);
    },
    [activeIndicators, toggleIndicator],
  );
  const ticks = useTradingStore((s) => s.ticks);
  const ticksRef = useRef(ticks);
  ticksRef.current = ticks;

  const getLivePrice = useCallback((symbol: string): number => {
    const tk = ticksRef.current[symbol];
    if (tk && tk.bid > 0 && tk.ask > 0) return (tk.bid + tk.ask) / 2;
    return getLastPrice(symbol);
  }, []);

  const [tradingMode, setTradingModeState] = useState<TradingMode>(() => getTradingMode());
  const [binaryOpen, setBinaryOpen] = useState<BinaryTrade[]>(() => getBinaryOpenTrades());
  const [binaryClosed, setBinaryClosed] = useState<BinaryClosedTrade[]>(() =>
    getBinaryClosedTrades(),
  );

  const syncBinary = useCallback(() => {
    setTradingModeState(getTradingMode());
    setBinaryOpen(getBinaryOpenTrades());
    setBinaryClosed(getBinaryClosedTrades());
    onOrderSuccess();
  }, [onOrderSuccess]);

  useEffect(() => {
    return subscribeBinary(() => {
      setTradingModeState(getTradingMode());
      setBinaryOpen(getBinaryOpenTrades());
      setBinaryClosed(getBinaryClosedTrades());
    });
  }, []);

  useEffect(() => {
    const id = setInterval(() => {
      const settled = settleExpiredBinaryTrades(getLivePrice);
      if (settled.length > 0) {
        onOrderSuccess();
        for (const c of settled) {
          if (c.status === "WIN") {
            toast.success(
              "ربح صفقة بيناري 🎉",
              `${c.symbol} • +$${c.profit.toFixed(2)}`,
            );
          } else if (c.status === "TIE") {
            toast.warning("تعادل — تم رد المبلغ", `${c.symbol} • $${c.amount}`);
          } else {
            toast.error("خسارة صفقة بيناري", `${c.symbol} • -$${c.amount.toFixed(2)}`);
          }
        }
      }
    }, 500);
    return () => clearInterval(id);
  }, [getLivePrice, onOrderSuccess]);

  const handleTradingModeChange = useCallback((mode: TradingMode) => {
    setTradingMode(mode);
    setTradingModeState(mode);
  }, []);

  const tickDecimals = symbolInfo?.tickSize
    ? String(symbolInfo.tickSize).split(".")[1]?.length || 2
    : 2;

  const chartElement = (
    <ChartPanel
      candles={replayCandles ?? candles ?? []}
      selectedSymbol={selectedSymbol}
      timeframe={replayCandles ? "1m" : timeframe}
      isDark={isDark}
      activeIndicators={activeIndicators}
      drawingTool={drawingTool}
      drawings={drawings}
      onAddDrawing={addDrawing}
      onUpdateDrawing={updateDrawing}
      onRemoveDrawing={removeDrawing}
      onDrawingComplete={() => setDrawingTool("none")}
      onDrawingToolSelect={setDrawingTool}
      onUndoDrawing={undoDrawing}
      onRedoDrawing={redoDrawing}
      magnetMode={chartPrefs.magnetMode}
      stayInDrawingMode={chartPrefs.stayInDrawingMode}
      showDrawingRail={showMobileTools}
      cleanMobile={tradingMode === "binary"}
      positions={chartPositions}
      orders={chartOrders}
      binaryTrades={binaryOpen}
      tick={replayCandles ? undefined : tick}
      liveCandle={replayCandles ? undefined : liveCandle}
      pipDigits={pipDigits}
      symbolInfo={symbolInfo}
      onModifyPosition={handleChartModifyPosition}
      replayTradeEvents={replayTradeEvents}
      isReplaying={isReplaying}
      activePlugins={activePlugins}
      onTogglePlugin={handleTogglePlugin}
      accountEquity={account?.equity ?? account?.balance ?? 0}
      accountId={activeAccountId}
      onQuickOrder={handleQuickOrder}
      onClearDrawings={clearDrawings}
      onClearIndicators={handleClearIndicators}
    />
  );

  if (!isDesktop) {
    return (
      <MobileOption1Shell
        selectedSymbol={selectedSymbol}
        symbols={symbols}
        onSymbolChange={setSelectedSymbol}
        timeframe={timeframe}
        onTimeframeChange={handleTimeframeChange}
        tick={tick}
        tickDecimals={tickDecimals}
        balance={account?.balance ?? 0}
        equity={account?.equity ?? account?.balance ?? 0}
        positions={positions || []}
        onClosePosition={handleMobileClosePosition}
        onCloseAllPositions={handleMobileCloseAll}
        onModifyPosition={handleChartModifyPosition}
        closingPositionId={closingPositionId}
        closingAll={closeAllPositions.isPending}
        activeBotsCount={bots.filter((b) => b.enabled).length}
        tradingMode={tradingMode}
        onTradingModeChange={handleTradingModeChange}
        binaryOpen={binaryOpen}
        binaryClosed={binaryClosed}
        getLivePrice={getLivePrice}
        onBinaryChange={syncBinary}
        showTools={showMobileTools}
        onToggleTools={() => setShowMobileTools((v) => !v)}
        onPlaceOrder={(side, quantity) => {
          if (!activeAccountId) {
            toast.warning("No Account", "يرجى الانتظار لتحميل الحساب");
            return;
          }
          void submitOrderDirect({
            accountId: activeAccountId,
            symbol: selectedSymbol,
            side,
            type: "MARKET",
            quantity,
          } as PlaceOrderInput)
            .then(() => {
              onOrderSuccess();
              toast.success(
                side === "BUY" ? "تم تنفيذ الشراء" : "تم تنفيذ البيع",
                `${selectedSymbol} • ${quantity}`,
              );
            })
            .catch(() => {
              // Error toast handled by submitOrderDirect
            });
        }}
        chartNode={
          <div className="flex-1 flex flex-col min-h-0">
            {showMobileTools && (
              <div className="shrink-0 flex items-center gap-1 px-2 py-1.5 border-b border-border bg-[#0f1218] overflow-x-auto no-scrollbar">
                {INDICATOR_REGISTRY.map((ind) => {
                  const active = activeIndicators.includes(ind.type);
                  return (
                    <button
                      key={ind.type}
                      type="button"
                      onClick={() => toggleIndicator(ind.type)}
                      className={
                        "px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap border " +
                        (active
                          ? "bg-primary/20 border-primary text-primary"
                          : "bg-secondary border-border text-muted-foreground")
                      }
                    >
                      {ind.label}
                    </button>
                  );
                })}
                {drawings.length > 0 && (
                  <button
                    type="button"
                    onClick={clearDrawings}
                    className="px-2 py-1 rounded-lg text-[10px] font-bold whitespace-nowrap border border-red-500/40 text-red-300 bg-red-500/10"
                  >
                    مسح الرسومات
                  </button>
                )}
              </div>
            )}
            <div className="flex-1 min-h-0 relative">{chartElement}</div>
          </div>
        }
        botNode={
          <TradingBotPanel
            symbols={symbols}
            selectedSymbol={selectedSymbol}
            tradingMode={tradingMode}
            bots={bots}
            logs={botLogs}
            onAddBot={addBot}
            onToggleBot={toggleBot}
            onUpdateBot={updateBot}
            onDeleteBot={deleteBot}
            onJumpToBot={(sym, tf) => handleJumpToBot(sym, tf)}
          />
        }
      />
    );
  }

  return (

    <div className="flex flex-col h-full overflow-hidden">
      {/* ── Top Toolbar ──────────────────────────────────── */}
      <ChartToolbar
        selectedSymbol={selectedSymbol}
        symbols={symbols}
        onSymbolChange={setSelectedSymbol}
        timeframe={timeframe}
        onTimeframeChange={handleTimeframeChange}
        activeIndicators={activeIndicators}
        onToggleIndicator={toggleIndicator}
        showIndicatorMenu={showIndicatorMenu}
        onToggleIndicatorMenu={() => setShowIndicatorMenu((v) => !v)}
        drawingTool={drawingTool}
        onDrawingTool={setDrawingTool}
        drawings={drawings}
        onClearDrawings={clearDrawings}
        rightPanel={rightPanel}
        onRightPanel={setRightPanel}
        showRightPanel={showRightPanel}
        onToggleRightPanel={() => setShowRightPanel((v) => !v)}
        tick={tick}
        symbolInfo={symbolInfo}
        isReplaying={isReplaying}
        replayAccountId={activeAccountId}
        activePlugins={activePlugins}
        onTogglePlugin={handleTogglePlugin}
        onSetIndicators={setIndicators}
        onSetPlugins={handleSetPlugins}
        magnetMode={chartPrefs.magnetMode}
        onCycleMagnet={cycleMagnetMode}
        stayInDrawingMode={chartPrefs.stayInDrawingMode}
        onToggleStayInDrawingMode={() =>
          updateChartPreferences({ stayInDrawingMode: !chartPrefs.stayInDrawingMode })
        }
      />

      <MarketClosedBanner symbolInfo={symbolInfo} />

      {/* ── Main Layout ──────────────────────────────────── */}
      <div className="flex flex-col md:flex-row flex-1 overflow-hidden">
        {/* Chart + Bottom Panel */}
        <div className="flex flex-col flex-1 min-w-0">
          {/* Chart Area */}
          <div className="flex-1 min-h-[200px] relative">
            <ChartPanel
              candles={replayCandles ?? candles ?? []}
              selectedSymbol={selectedSymbol}
              timeframe={replayCandles ? "1m" : timeframe}
              isDark={isDark}
              activeIndicators={activeIndicators}
              drawingTool={drawingTool}
              drawings={drawings}
              onAddDrawing={addDrawing}
              onUpdateDrawing={updateDrawing}
              onRemoveDrawing={removeDrawing}
              onDrawingComplete={() => setDrawingTool("none")}
              onDrawingToolSelect={setDrawingTool}
              onUndoDrawing={undoDrawing}
              onRedoDrawing={redoDrawing}
              magnetMode={chartPrefs.magnetMode}
              stayInDrawingMode={chartPrefs.stayInDrawingMode}
              positions={chartPositions}
              orders={chartOrders}
              tick={replayCandles ? undefined : tick}
              liveCandle={replayCandles ? undefined : liveCandle}
              pipDigits={pipDigits}
              symbolInfo={symbolInfo}
              onModifyPosition={handleChartModifyPosition}
              replayTradeEvents={replayTradeEvents}
              isReplaying={isReplaying}
              activePlugins={activePlugins}
              onTogglePlugin={handleTogglePlugin}
              accountEquity={account?.equity ?? account?.balance ?? 0}
              accountId={activeAccountId}
              onQuickOrder={handleQuickOrder}
              onClearDrawings={clearDrawings}
              onClearIndicators={handleClearIndicators}
            />
          </div>

          {/* Replay timeline scrubber — disabled until the feature is QA'd */}
          {REPLAY_ENABLED && isReplaying && activeAccountId != null && (
            <ReplayScrubber accountId={activeAccountId} />
          )}

          {/* ── Resize Handle ── */}
          <div
            onMouseDown={handleResizeStart}
            onTouchStart={handleResizeStart}
            className="hidden md:flex h-1.5 cursor-row-resize items-center justify-center hover:bg-primary/20 active:bg-primary/30 transition-colors group border-t border-border bg-secondary/40 touch-none"
          >
            <div className="w-8 h-0.5 rounded-full bg-border group-hover:bg-primary/50 transition-colors" />
          </div>

          {/* Bottom Panel (Positions / Orders / Journal / Calendar / News) */}
          <BottomPanel
            tab={bottomTab}
            onTabChange={setBottomTab}
            positions={positions}
            orders={orders}
            accountId={activeAccountId}
            onModifyPosition={setModifyingPosition}
            onModifyOrder={setModifyingOrder}
            onSelectPositionSymbol={setSelectedSymbol}
            onSelectOrderSymbol={setSelectedSymbol}
            height={bottomPanelHeight}
            isFeedConnected={isFeedConnected}
            journalEntries={journalEntries}
            journalLoading={journalLoading}
            onCreateJournal={createJournal}
            onUpdateJournal={updateJournal}
            onDeleteJournal={deleteJournal}
          />
        </div>

        {/* Right Panel */}
        {showRightPanel && (
          <div className="hidden md:flex w-full md:w-[280px] xl:w-[320px] border-t md:border-t-0 md:border-l border-border flex-col bg-card overflow-hidden shrink-0 md:max-h-none">
            {rightPanel === "order" && (
              <OrderPanel
                symbol={selectedSymbol}
                symbolInfo={symbolInfo}
                tick={tick}
                accountId={activeAccountId}
                oneClick={oneClick}
                onToggleOneClick={toggleOneClick}
                onConfirmOrder={setConfirmOrder}
                accountBalance={account?.balance}
                isFeedConnected={isFeedConnected}
                soundMuted={soundMuted}
                onToggleMute={toggleSoundMute}
                onOrderSuccess={onOrderSuccess}
              />
            )}
            {rightPanel === "dom" && <DOMPanel symbol={selectedSymbol} tick={tick} />}
            {rightPanel === "watchlist" && (
              <WatchlistPanel
                symbols={symbols}
                ticks={ticks}
                selectedSymbol={selectedSymbol}
                onSelect={setSelectedSymbol}
                oneClick={oneClick}
                accountId={activeAccountId}
                isFeedConnected={isFeedConnected}
              />
            )}
            {rightPanel === "news" && (
              <div className="flex-1 overflow-y-auto p-2 space-y-2">
                <MarketNewsFeed symbol={selectedSymbol} />
              </div>
            )}
            {rightPanel === "tv-analysis" && (
              <div className="flex-1 overflow-hidden">
                <TradingViewTechnicalAnalysis
                  symbol={selectedSymbol}
                  theme={isDark ? "dark" : "light"}
                  interval={timeframe}
                  width="100%"
                  height="100%"
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

