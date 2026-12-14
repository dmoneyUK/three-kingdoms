import { useEffect, useRef, useState, type KeyboardEventHandler, type ReactNode } from "react";
import { exportAttackDodgeUxTrace } from "../../attack-dodge-ux-trace";
import { BUILD_LABEL, BUILD_SHA } from "../../build-info";
import type { Card } from "../../../game/model";

export function Countdown({ durationMs, deadline = 0, visibleAt = 0, label = "Continuing in", responseTimer = false, compactEvent = false, suppressed = false }: { durationMs: number; deadline?: number; visibleAt?: number; label?: string; responseTimer?: boolean; compactEvent?: boolean; suppressed?: boolean }) {
  const [remainingMs, setRemainingMs] = useState(durationMs);
  const [visible, setVisible] = useState(visibleAt === 0);
  useEffect(() => {
    const endAt = deadline > 0 ? deadline : Date.now() + durationMs;
    const update = () => { const now = Date.now(); setRemainingMs(Math.max(0, endAt - now)); setVisible(now >= visibleAt); };
    update();
    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [deadline, durationMs, visibleAt]);
  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const urgency = remainingSeconds <= 5 ? "critical" : remainingSeconds <= 10 ? "urgent" : "calm";
  const countdownLabel = responseTimer ? "Response Time" : label;
  if (!visible || suppressed) return null;
  return <div className={`visible-countdown ${responseTimer ? "visible-countdown-response" : ""} ${compactEvent ? "visible-countdown-event" : ""}`} role={responseTimer || compactEvent ? "timer" : undefined} aria-label={`${countdownLabel} ${remainingSeconds} seconds`} data-countdown-urgency={responseTimer || compactEvent ? urgency : undefined}>
    {responseTimer ? <i className="countdown-hourglass" aria-hidden="true">⌛</i> : compactEvent ? null : <span>{countdownLabel}</span>}
    <b>{remainingSeconds}s</b>
  </div>;
}

export function PrivateDrawCountdown({ cards, visible, deadline, seat, durationMs }: { cards: readonly Card[]; visible: boolean; deadline: number; seat: { kind: "response" | "harvest" | "rescue" } | null; durationMs: number }) {
  if (!visible) return null;
  return <Countdown key={cards.map((card) => card.id).join("-")} durationMs={durationMs} deadline={deadline} label="Cards close in" compactEvent suppressed={seat?.kind === "response" || seat?.kind === "harvest"} />;
}

export function TraceDownloadControl({ buttonClassName, fallbackClassName, onKeyDown }: {
  buttonClassName: string;
  fallbackClassName: string;
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
}) {
  const [preparedFile, setPreparedFile] = useState<{ url: string; name: string } | null>(null);
  const [traceNotice, setTraceNotice] = useState("");
  useEffect(() => {
    if (!preparedFile) return;
    return () => URL.revokeObjectURL(preparedFile.url);
  }, [preparedFile]);

  const downloadTrace = () => {
    try {
      const name = `wtk-game-ux-trace-${new Date().toISOString().replaceAll(":", "-")}.json`;
      const url = URL.createObjectURL(new Blob([exportAttackDodgeUxTrace()], { type: "application/json" }));
      setPreparedFile({ url, name });
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setTraceNotice("Download requested. If it did not appear, tap Save trace file below.");
    } catch {
      setTraceNotice("Could not prepare the UX trace in this browser.");
    }
  };

  return <>
    <button type="button" className={buttonClassName} onClick={downloadTrace} onKeyDown={onKeyDown}>Download UX trace</button>
    {preparedFile && <a className={fallbackClassName} href={preparedFile.url} download={preparedFile.name}>Save trace file</a>}
    {traceNotice && <small className="stage-system-diagnostics-status" role="status">{traceNotice}</small>}
  </>;
}

export function ServerDiagnosticsDownloadControl({ onDownload, buttonClassName, fallbackClassName, onKeyDown }: {
  onDownload: () => Promise<Blob>;
  buttonClassName: string;
  fallbackClassName: string;
  onKeyDown?: KeyboardEventHandler<HTMLButtonElement>;
}) {
  const [preparedFile, setPreparedFile] = useState<{ url: string; name: string } | null>(null);
  const [notice, setNotice] = useState("");
  const [downloading, setDownloading] = useState(false);
  useEffect(() => {
    if (!preparedFile) return;
    return () => URL.revokeObjectURL(preparedFile.url);
  }, [preparedFile]);

  const downloadLogs = async () => {
    setDownloading(true);
    setNotice("");
    try {
      const blob = await onDownload();
      const name = `wtk-server-diagnostics-${new Date().toISOString().replaceAll(":", "-")}.json`;
      const url = URL.createObjectURL(blob);
      setPreparedFile({ url, name });
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      document.body.append(link);
      link.click();
      link.remove();
      setNotice("Download requested. If it did not appear, tap Save server log file below.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Server diagnostics could not be downloaded. Please try again.");
    } finally {
      setDownloading(false);
    }
  };

  return <>
    <button type="button" className={buttonClassName} onClick={() => void downloadLogs()} onKeyDown={onKeyDown} disabled={downloading}>
      {downloading ? "Preparing server logs…" : "Download server logs"}
    </button>
    {preparedFile && <a className={fallbackClassName} href={preparedFile.url} download={preparedFile.name}>Save server log file</a>}
    {notice && <small className="stage-system-diagnostics-status" role="status">{notice}</small>}
  </>;
}

type GameSystemMenuProps = {
  onLeave: () => void;
  messages: readonly { id: string; message: string }[];
  messagesCollapsed: boolean;
  onToggleMessages: () => void;
  historyMode?: "observed" | "snapshot";
  historyGap?: boolean;
  historyEvicted?: boolean;
  historyScopeKey?: string;
  onDownloadServerDiagnostics?: () => Promise<Blob>;
};

export function GameSystemMenu(props: GameSystemMenuProps) {
  return <GameSystemMenuView key={props.historyScopeKey ?? ""} {...props} />;
}

function GameSystemMenuView({ onLeave, messages, messagesCollapsed, onToggleMessages,
  historyMode = "observed",
  historyGap = false,
  historyEvicted = false,
  onDownloadServerDiagnostics = async () => { throw new Error("Server diagnostics are unavailable in this view."); } }: GameSystemMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [pageAnchor, setPageAnchor] = useState<string | null>(null);
  const [newestAnnouncement, setNewestAnnouncement] = useState("");
  const lastAnnouncedKey = useRef<string | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const newest = messages.at(-1);
  const newestKey = newest ? newest.id + "\u0000" + newest.message : null;
  const anchorIndex = pageAnchor ? messages.findIndex((entry) => entry.id === pageAnchor) : -1;
  const anchorMissing = Boolean(pageAnchor && anchorIndex < 0);
  const latestStart = Math.max(0, messages.length - 50);
  const pageStart = !pageAnchor || anchorMissing ? latestStart : anchorIndex;
  const visibleMessages = messages.slice(pageStart, pageStart + 50);
  const pageEnd = pageStart + visibleMessages.length;
  const setPageStart = (start: number) => {
    setPageAnchor(messages[start]?.id ?? null);
  };
  useEffect(() => {
    if (newestKey !== lastAnnouncedKey.current) {
      lastAnnouncedKey.current = newestKey;
      setNewestAnnouncement(newest?.message ?? "");
    }
  }, [newest?.message, newestKey]);
  const confirmExit = () => {
    if (window.confirm("Exit this game?")) onLeave();
    else menuButtonRef.current?.focus();
  };
  const closeMenuOnEscape = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Escape") {
      setMenuOpen(false);
      menuButtonRef.current?.focus();
    }
  };
  const toggleMessages = () => {
    setPageAnchor(null);
    onToggleMessages();
  };
  return <div className="stage-system-menu" data-system-menu-placement="guidance">
    <div id="stage-system-menu-actions" className="stage-system-menu-actions" role="group" aria-label="System menu actions" hidden={!menuOpen}>
      <small className="stage-system-build-sha" data-build-sha={BUILD_SHA}><span>BUILD {BUILD_LABEL}</span><code>GitHub Actions SHA · {BUILD_SHA}</code></small>
      <aside className={"game-messages " + (messagesCollapsed ? "collapsed" : "")} aria-label="Game Messages">
        <header><button type="button" className="stage-system-game-messages-toggle" onClick={toggleMessages} aria-label={messagesCollapsed ? "Expand game messages" : "Collapse game messages"} aria-controls="stage-system-game-messages-list" aria-expanded={!messagesCollapsed}>
          <span>Game Messages</span><span aria-hidden="true">{messagesCollapsed ? "＋" : "−"}</span>
        </button></header>
        {!messagesCollapsed && <div className="stage-system-game-messages-coverage">
          <p>Observed public messages in this session; some messages may be missing.</p>
          {historyMode === "snapshot" && <p>Current snapshot only; earlier messages may be missing.</p>}
          {historyGap && <p>A gap or reset was detected; only the current observed segment is retained.</p>}
          {historyEvicted && <p>The oldest retained messages were evicted by the history limit.</p>}
        </div>}
        {!messagesCollapsed && <p className="stage-system-game-messages-announcement" aria-live="polite" aria-atomic="true">{newestAnnouncement}</p>}
        {!messagesCollapsed && <div id="stage-system-game-messages-list" className="stage-system-game-messages-list" aria-live="polite" aria-relevant="text">
          {visibleMessages.length ? visibleMessages.map((entry) => <p className={entry.id === newest?.id ? "latest" : ""} aria-live="off" key={entry.id}><span>{entry.message}</span></p>) : <p className="empty" aria-live="off">No gameplay messages yet.</p>}
        </div>}
        {!messagesCollapsed && messages.length > 0 && <nav className="stage-system-game-messages-paging" aria-label="Game message pages">
          <button type="button" aria-label="Older messages" disabled={pageStart === 0} onClick={() => setPageStart(Math.max(0, pageStart - 50))}>Older</button>
          <span>{pageStart + 1}–{pageEnd} of {messages.length}</span>
          <button type="button" aria-label="Newer messages" disabled={pageEnd >= messages.length} onClick={() => setPageStart(Math.min(latestStart, pageStart + 50))}>Newer</button>
        </nav>}
        {!messagesCollapsed && anchorMissing && <p className="stage-system-game-messages-page-notice" role="status">The selected page is no longer available. Showing the latest messages.</p>}
      </aside>
      <TraceDownloadControl buttonClassName="stage-system-diagnostics" fallbackClassName="stage-system-diagnostics stage-system-diagnostics-fallback" onKeyDown={closeMenuOnEscape} />
      <ServerDiagnosticsDownloadControl onDownload={onDownloadServerDiagnostics} buttonClassName="stage-system-diagnostics" fallbackClassName="stage-system-diagnostics stage-system-diagnostics-fallback" onKeyDown={closeMenuOnEscape} />
      <button type="button" className="stage-system-exit" onClick={confirmExit} onKeyDown={closeMenuOnEscape}>Exit Game</button>
    </div>
    <button ref={menuButtonRef} type="button" className="stage-system-menu-trigger" aria-label="System menu" aria-expanded={menuOpen} aria-controls="stage-system-menu-actions" onClick={() => setMenuOpen((open) => !open)} onKeyDown={closeMenuOnEscape}><span aria-hidden="true">⚙︎</span></button>
  </div>;
}

export function StageSystemCluster({ publicResponseTimerPending, responseTimer, eventTimer }: { publicResponseTimerPending: boolean; responseTimer?: ReactNode; eventTimer?: ReactNode }) {
  return <div className="stage-system-cluster" data-stage-system-cluster="true" data-public-response-timer-pending={publicResponseTimerPending ? "true" : undefined} role="group" aria-label="Game countdowns">
    {eventTimer}
    {responseTimer}
  </div>;
}
