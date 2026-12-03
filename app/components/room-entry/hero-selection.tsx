import { useState } from "react";
import type { Room } from "../../room-session/room-contracts";
import { HeroPortrait } from "../game/hero-portrait";
import type { Hero, Player } from "../game/player-types";
import { heroDefinition, heroName, heroSkillNames } from "../hero-view-helpers";
import { Brand } from "./entry-brand";
import { HeroInfoDialog } from "./hero-details";

type HeroSelectionData = Readonly<Omit<Pick<Room, "code" | "isTestController" | "meId" | "myRole" | "isMyAction" | "actionPlayerId" | "isTestRoom">, "players"> & {
  myHeroOptions: readonly Hero[];
  players: readonly Readonly<Pick<Player, "id" | "name" | "seat" | "hero" | "generalReady">>[];
}>;

type HeroSelectionProps = { room: HeroSelectionData; busy: boolean; error: string; onChoose: (heroId: string) => void; onLeave: () => void };

export function HeroSelection({ room, busy, error, onChoose, onLeave }: HeroSelectionProps) {
  const [selected, setSelected] = useState(room.myHeroOptions[0]?.id ?? "");
  const [infoHero, setInfoHero] = useState<Hero | null>(null);
  const me = room.players.find((player) => player.id === room.meId);
  const roleLabel = room.myRole ?? "Role pending";
  const waiting = Boolean(me?.hero) || !room.isMyAction;
  const chosenCount = room.players.filter((player) => player.generalReady).length;
  const effectiveSelected = room.myHeroOptions.some((hero) => hero.id === selected) ? selected : room.myHeroOptions[0]?.id ?? "";
  const testHeroMode = room.isTestRoom && Boolean(room.isTestController);
  const selectedTestHero = room.myHeroOptions.find((hero) => hero.id === effectiveSelected) ?? null;
  const selector = room.players.find((player) => player.id === room.actionPlayerId);
  const waitingMessage = me?.hero ? `Waiting for the other players · ${chosenCount}/${room.players.length} ready` : `Waiting for ${selector?.name ?? "the current seat"} to choose · ${chosenCount}/${room.players.length} ready`;
  return <main className="hero-shell"><header className="topbar"><Brand /><div className="room"><span className="live-dot" /> ROOM <b>{room.code}</b><span>Choose a hero</span></div><button className="text-button" onClick={onLeave}>Exit</button></header>
    <section className="hero-stage"><div className="hero-stage-head"><span className="eyebrow">{room.isTestController ? `TEST CONTROLLER · ${me?.name?.toUpperCase()}` : "GENERAL SELECTION"}</span><h1>{me?.hero ? "Your general is chosen" : room.isMyAction ? "Choose your general" : "Waiting for selection"}</h1><div className="hero-role-banner" role="status" aria-label={`Your secret role is ${roleLabel}`}><span>YOUR SECRET ROLE</span><strong>{roleLabel}</strong></div><p>{waiting ? waitingMessage : testHeroMode ? `Choose a specific hero for Seat ${(me?.seat ?? 0) + 1}. Each implemented Standard hero can be assigned once.` : room.myRole === "Lord" ? "As Lord, choose from five generals. Your identity will be visible at the table." : "Choose one of your three private candidates."}</p></div>
      {waiting ? <div className="chosen-wait"><div className="seal">{me?.hero ? "✓" : "…"}</div>{me?.hero && (() => { const chosenHero = heroDefinition(me.hero); return chosenHero ? <div className="chosen-hero-art" data-hero-id={chosenHero.id}><HeroPortrait hero={chosenHero} /></div> : null; })()}<b>{me?.hero ? heroName(me.hero) : `Waiting for ${selector?.name ?? "the current seat"}`}</b><span>{me?.hero ? "Locked in" : "Your private candidates are ready."}</span><div className="ready-list">{room.players.map((player) => <small key={player.id} className={player.generalReady ? "ready" : ""}>{player.name} {player.generalReady ? testHeroMode && player.hero ? `· ${heroName(player.hero)}` : "✓" : "…"}</small>)}</div></div> : testHeroMode ? <div className="test-hero-picker" data-testid="test-hero-picker"><label htmlFor="test-hero-choice"><span>HERO FOR SEAT {(me?.seat ?? 0) + 1} · {me?.name}</span><select id="test-hero-choice" aria-label={`Choose a test hero for ${me?.name ?? "this seat"}`} value={effectiveSelected} disabled={busy} onChange={(event) => setSelected(event.target.value)}>{room.myHeroOptions.map((hero) => <option value={hero.id} key={hero.id}>{hero.name} · {hero.faction}</option>)}</select></label>{selectedTestHero && <div className="test-hero-preview"><div className="test-hero-portrait" data-hero-id={selectedTestHero.id}><HeroPortrait hero={selectedTestHero} /></div><div className="test-hero-summary"><span>{selectedTestHero.faction} · {"♥".repeat(selectedTestHero.hp)} · {selectedTestHero.hp} HP</span><h2>{selectedTestHero.name}</h2><p>{heroSkillNames(selectedTestHero).join(" · ")}</p></div><button type="button" className="hero-info-button" aria-label={`View ${selectedTestHero.name} information`} onClick={() => setInfoHero(selectedTestHero)}>i</button></div>}<p className="test-hero-guidance">Only unused, implemented Standard heroes are offered. Confirm to assign this hero to the current test seat.</p></div> : <div className={`hero-choice-grid hero-choice-grid-${room.myHeroOptions.length}`}>{room.myHeroOptions.map((hero) => <div className={`hero-choice-wrap ${effectiveSelected === hero.id ? "selected" : ""}`} key={hero.id}><button type="button" aria-label={`Select ${hero.name}`} aria-pressed={effectiveSelected === hero.id} className={`hero-choice ${hero.faction.toLowerCase()} ${effectiveSelected === hero.id ? "selected" : ""}`} onClick={() => setSelected(hero.id)}><span className="faction">{hero.faction}</span><div className="hero-monogram" data-hero-id={hero.id}><HeroPortrait hero={hero} /></div><h2>{hero.name}</h2><span className="hero-hp">{"♥".repeat(hero.hp)}</span><p>{heroSkillNames(hero).join(" · ")}</p><i>{effectiveSelected === hero.id ? "SELECTED" : "CHOOSE"}</i></button><button type="button" className="hero-info-button" aria-label={`View ${hero.name} information`} onClick={() => setInfoHero(hero)}>i</button></div>)}</div>}
      {!waiting && <div className="hero-confirm"><span>{testHeroMode ? "Each hero can be assigned to one test seat only." : "General choices remain private until the match begins."}</span><button className="gold-button" disabled={busy || !effectiveSelected} onClick={() => onChoose(effectiveSelected)}>{busy ? "Locking in…" : `Confirm ${room.myHeroOptions.find((hero) => hero.id === effectiveSelected)?.name ?? "hero"}`}</button></div>}{error && <p className="error hero-error" role="alert">{error}</p>}{infoHero && <HeroInfoDialog hero={infoHero} onClose={() => setInfoHero(null)} />}
    </section></main>;
}
