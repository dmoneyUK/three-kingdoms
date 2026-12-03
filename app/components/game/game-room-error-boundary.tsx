import { Component, type ReactNode } from "react";
import { recordAttackDodgeUxTrace } from "../../attack-dodge-ux-trace";
import { BUILD_SHA } from "../../build-info";
import { gameRenderFailureDiagnostic } from "../../../game/game-screen-recovery";
import type { Room } from "../../room-session/room-contracts";
import { TraceDownloadControl } from "./game-system-controls";

export class GameRoomErrorBoundary extends Component<{ room: Room; onRecover: () => unknown | Promise<unknown>; onLeave?: () => void; children: ReactNode }, { failed: boolean; retrying: boolean }> {
  state = { failed: false, retrying: false };

  componentDidCatch(error: Error, info: { componentStack?: string }) {
    const diagnostic = gameRenderFailureDiagnostic(error, info.componentStack ?? "", this.props.room, BUILD_SHA);
    recordAttackDodgeUxTrace("game-room-render-failure", diagnostic);
    console.error("[GameRoom render failure]", diagnostic);
    this.setState({ failed: true, retrying: false });
  }

  recover = async () => {
    if (this.state.retrying) return;
    recordAttackDodgeUxTrace("game-screen-retry", { phase: this.props.room.phase, currentActionKind: this.props.room.currentAction?.kind ?? null });
    this.setState({ retrying: true });
    try {
      if (await this.props.onRecover()) this.setState({ failed: false });
    } catch { /* Keep the recoverable error and trace download after a failed GET. */ }
    finally { this.setState({ retrying: false }); }
  };

  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="landing-shell"><section className="entry-card recovery-card"><span className="eyebrow">GAME SCREEN ERROR</span><h1>The game screen encountered an error.</h1><p>Your session is saved. Retry the current game screen.</p><TraceDownloadControl buttonClassName="outline-button trace-download-landing" fallbackClassName="outline-button trace-download-landing trace-download-fallback" /><button className="gold-button" disabled={this.state.retrying} onClick={this.recover}>{this.state.retrying ? "Retrying…" : "Retry game screen"}</button>{this.props.onLeave && <button className="outline-button" onClick={this.props.onLeave}>Leave game</button>}</section></main>;
  }
}
