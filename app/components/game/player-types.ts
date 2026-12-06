import type { HeroSkill } from "../../../game/heroes";
import type { Card } from "../../../game/model";

export type Hero = { id: string; name: string; faction: string; hp: number; ability: string; skill?: string; skills?: readonly HeroSkill[] };
export type Player = { id: string; name: string; seat: number; hero: string | null; generalReady: boolean; ready: boolean; hp: number | null; maxHp: number | null; alive: boolean; connected: boolean; handCount: number; judgementCards: Card[]; equipmentCards: Card[]; attackRange: number; distance: number | null; isHost: boolean; isTestPlayer: boolean; isBot: boolean; botStatus?: "thinking" | "waiting_for_human" | "unsupported" | "error" | null; role: string | null };
