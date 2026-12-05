import { useEffect, useLayoutEffect, useRef } from "react";
import { HeroPortrait } from "../game/hero-portrait";
import type { Hero } from "../game/player-types";

export function HeroInfoDialog({ hero, onClose }: { hero: Hero; onClose: () => void }) {
  const skills = hero.skills?.length ? hero.skills : [{ name: hero.skill ?? "Hero Skill", description: hero.ability }];
  return <div className="card-info-backdrop" role="presentation" onClick={(event) => event.target === event.currentTarget && onClose()}><section className="card-info-dialog hero-info-dialog" role="dialog" aria-modal="true" aria-labelledby="hero-info-title"><button type="button" className="card-info-close" onClick={onClose} aria-label="Close hero information">×</button><span>HERO INFORMATION</span><small>{hero.faction} · {"♥".repeat(hero.hp)} · {hero.hp} HP</small><h2 id="hero-info-title">{hero.name}</h2>{skills.map((skill) => <div className="hero-info-skill-block" key={skill.name}><strong className="hero-info-skill">{skill.name}</strong><p>{skill.description}</p></div>)}<em>Only you can see this information.</em></section></div>;
}

export function HeroDetailsPreview({ hero, onClose, returnFocusTo }: { hero: Hero; onClose: (restoreFocus?: boolean) => void; returnFocusTo: HTMLElement | null }) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const skills = hero.skills?.length ? hero.skills : [{ name: hero.skill ?? "Hero Skill", description: hero.ability }];

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const table = stage?.closest(".play-table") as HTMLElement | null;
    const dock = document.querySelector<HTMLElement>(".local-player-dock");
    if (!stage || !table) return;

    const initialStyle = getComputedStyle(stage);
    const baseTop = Number.parseFloat(initialStyle.top) || 0;
    const baseBottom = Number.parseFloat(initialStyle.bottom) || 0;
    const seats = [...table.querySelectorAll<HTMLElement>(".player-board .opponent-player-card[data-player-anchor]")];
    const measureSafeStage = () => {
      const tableRect = table.getBoundingClientRect();
      const panelBounds = panelRef.current?.getBoundingClientRect();
      const intersectingSeatBottoms = panelBounds
        ? seats.map((seat) => seat.getBoundingClientRect()).filter((seat) => seat.left < panelBounds.right && seat.right > panelBounds.left).map((seat) => seat.bottom)
        : [];
      const seatBottom = Math.max(0, ...intersectingSeatBottoms);
      const dockTop = dock?.getBoundingClientRect().top;
      const requiredTop = seatBottom ? Math.ceil(seatBottom + 8 - tableRect.top) : baseTop;
      const top = Math.min(Math.max(baseTop, requiredTop), Math.max(0, tableRect.height - baseBottom - 1));
      const requiredBottom = dockTop === undefined ? baseBottom : Math.ceil(tableRect.bottom - (dockTop - 8));
      const bottom = Math.min(Math.max(baseBottom, requiredBottom), Math.max(0, tableRect.height - top - 1));
      if (stage.style.top !== `${top}px`) stage.style.top = `${top}px`;
      if (stage.style.bottom !== `${bottom}px`) stage.style.bottom = `${bottom}px`;
    };

    measureSafeStage();
    window.addEventListener("resize", measureSafeStage);
    window.visualViewport?.addEventListener("resize", measureSafeStage);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measureSafeStage);
    observer?.observe(table);
    if (dock) observer?.observe(dock);
    seats.forEach((seat) => observer?.observe(seat));
    return () => {
      window.removeEventListener("resize", measureSafeStage);
      window.visualViewport?.removeEventListener("resize", measureSafeStage);
      observer?.disconnect();
    };
  }, []);

  useEffect(() => {
    closeButtonRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const dismissOutsideTap = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && panelRef.current?.contains(target)) return;
      // Let the opener receive its click so it can toggle this preview closed.
      if (target instanceof Node && returnFocusTo?.contains(target)) return;
      // The battlefield stage has pointer-events:none outside its panel, so
      // dismissing here leaves the underlying gameplay control fully usable.
      onClose(false);
    };
    document.addEventListener("pointerdown", dismissOutsideTap);
    return () => document.removeEventListener("pointerdown", dismissOutsideTap);
  }, [onClose, returnFocusTo]);

  return <div ref={stageRef} className="card-details-stage hero-details-stage" data-hero-details-stage="true">
    <section ref={panelRef} className="hero-details-panel" role="dialog" aria-modal="false" aria-labelledby="hero-details-title">
      <div className="hero-details-profile">
        <div className="hero-details-art" role="img" aria-label={`${hero.name} portrait`} data-hero-id={hero.id}><HeroPortrait hero={hero} /></div>
        <div className="hero-details-identity">
          <h2 id="hero-details-title">{hero.name}</h2>
        </div>
        <button ref={closeButtonRef} type="button" className="card-info-close hero-details-close" onClick={() => onClose()} aria-label={`Close ${hero.name} details`}>×</button>
      </div>
      {/* The scrollable skills region needs keyboard focus to expose long descriptions. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className="hero-details-skills" role="region" aria-label={`${hero.name} skills and descriptions`} tabIndex={0}>
        {skills.map((skill) => <section className="hero-details-skill" key={skill.name}>
          <h3>{skill.name}</h3>
          <p>{skill.description}</p>
        </section>)}
      </div>
    </section>
  </div>;
}
