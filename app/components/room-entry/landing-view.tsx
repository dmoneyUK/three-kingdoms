import type { FormEvent, ReactNode } from "react";
import { Brand, Role } from "./entry-brand";

export type LandingViewProps = {
  name: string;
  onNameChange: (name: string) => void;
  code: string;
  onCodeChange: (code: string) => void;
  busy: boolean;
  connectionInterrupted: boolean;
  error: string;
  traceControl: ReactNode;
  onCreate: () => unknown;
  onJoin: () => unknown;
};

export function LandingView({
  name,
  onNameChange,
  code,
  onCodeChange,
  busy,
  connectionInterrupted,
  error,
  traceControl,
  onCreate,
  onJoin,
}: LandingViewProps) {
  function submitJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onJoin();
  }

  return (
    <main className="landing-shell">
      {connectionInterrupted && <p role="status">Connection interrupted. Reconnecting…</p>}
      <div className="mist mist-one" /><div className="mist mist-two" />
      <header className="landing-nav"><Brand /><span>CLASSIC HIDDEN-ROLE MODE</span></header>
      <section className="landing-grid">
        <div className="intro">
          <span className="eyebrow">A PRIVATE TABLE FOR FRIENDS</span>
          <h1>Strategy has<br /><em>four faces.</em></h1>
          <p>Rule the realm. Defend your lord. Overthrow the throne. Or outlive them all.</p>
          <div className="role-row"><Role title="Lord" glyph="主" /><Role title="Loyalist" glyph="忠" /><Role title="Rebel" glyph="反" /><Role title="Spy" glyph="内" /></div>
        </div>
        <div className="entry-card">
          <div className="entry-title"><span>ENTER THE REALM</span><small>4–6 players</small></div>
          <label className="test-player-name"><span>PLAYER NAME</span><input value={name} onChange={(event) => onNameChange(event.target.value.slice(0, 20))} maxLength={20} placeholder="Enter your name" autoComplete="nickname" /></label>
          <button className="gold-button" disabled={busy || name.trim().length < 2} onClick={onCreate}>{busy ? "Preparing…" : "Host Game"}</button>
          <div className="divider"><span>OR JOIN A GAME</span></div>
          <form onSubmit={submitJoin}>
            <label><span>ROOM CODE</span><input className="code-input" value={code} onChange={(event) => onCodeChange(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5))} maxLength={5} placeholder="ABCDE" autoCapitalize="characters" /></label>
            <button className="outline-button" disabled={busy || name.trim().length < 2 || code.length !== 5}>Join Game</button>
          </form>
          {error && <p className="error" role="alert">{error}</p>}
          {traceControl}
          <small className="privacy-note">Your secret role and player key stay private on this device.</small>
        </div>
      </section>
      <footer className="landing-foot"><span>THREE KINGDOMS</span><span>Original English adaptation · Classic social strategy</span></footer>
    </main>
  );
}
