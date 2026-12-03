import { isEntourageDodgeFor } from "../../game/entourage-presentation";
import { cardDefinition } from "../../game/cards";
import { PUBLIC_H4_CARD_KIND_REFERENCES } from "../../game/public-h4-copy";
import { verifiedPlayerCopy } from "../../game/verified-player-copy";
import type { PresentationAttackDodgeResponse } from "../../game/presentation-v2";
import type { CardKind } from "../../game/model";
import type { PlayTargetRejectionView } from "../../game/protocol.js";
import type { Player } from "../components/game/player-types";

export const HERO_SKILL_EFFECT_IDS: Record<string, Record<string, readonly string[]>> = {
  "cao-cao": { Treachery: ["cao_cao_jianxiong"], Entourage: ["cao_cao_hujia"] },
  simayi: { Retaliation: ["sima_yi_fankui"], Necromancy: ["sima_yi_guicai"] },
  "xiahou-dun": { Stauchness: ["xiahou_dun_ganglie"] },
  "zhang-liao": { Assault: ["zhang_liao_assault"] },
  "xu-chu": { "Bared Bodied": ["xu_chu_bared_bodied"] },
  "ma-chao": { Cavalry: ["ma_chao_cavalry"] },
  "guo-jia": { "Jealousy of God": ["guo_jia_jealousy_of_god"], Legacy: ["guo_jia_legacy"] },
  "zhen-ji": { "Godess of Luo River": ["zhen_ji_luoshen"] },
  "liu-bei": { Benevolence: ["liu_bei_rende"], Influencing: ["liu_bei_jijiang"] },
  "sun-quan": { Equilibrium: ["sun_quan_zhiheng"] },
  "gan-ning": { Ambushment: ["gan_ning_qixi"] },
  "lü-meng": { Composure: ["lu_meng_keji"] },
  "yue-jin": { Dauntless: ["yue_jin_dauntless"] },
  "zhou-yu": { Heroic: ["zhou_yu_yingzi"], "Sowing Distrust": ["zhou_yu_fanjian"] },
  "lu-xun": { "Second Wind": ["lu_xun_second_wind"] },
  daqiao: { Captivating: ["daqiao_captivating"], Deflection: ["daqiao_deflection"] },
  "diao-chan": { Lust: ["diao_chan_lust"], "Beauty Outshining the Moon": ["diao_chan_beauty_outshining_moon"] },
  "hua-tuo": { "Prodigal Healer": ["hua_tuo_prodigal_healer"] },
  "sun-shangxiang": { Betrothment: ["sun_shangxiang_betrothment"], Daredevil: ["sun_shangxiang_daredevil"] },
  "huang-yueying": { Cultivation: ["huang_yueying_cultivation"] },
  "huang-gai": { "Self Sacrifice": ["huang_gai_kurou"] },
  "zhuge-liang": { Stargazing: ["zhuge_liang_stargazing"] },
  "lady-gan": { "Divine Wisdom": ["lady_gan_divine_wisdom"], Prudence: ["lady_gan_prudence"] },
};

export const LOCAL_DOCK_INLINE_TRIGGER_CHOICE_EFFECT_IDS = new Set(["hua_xiong_triumphant"]);

export const HERO_PASSIVE_SKILL_NAMES: Record<string, readonly string[]> = {
  "zhang-fei": ["Battle Cry"],
  "zhuge-liang": ["Empty Fortress Strategem"],
  "ma-chao": ["Horse Riding"],
  "huang-yueying": ["Wizardry"],
  "sun-quan": ["Deliverance"],
  "lu-xun": ["Modesty"],
  "lü-bu": ["Unrivaled"],
  huaxiong: ["Triumphant"],
  "gongsun-zan": ["Militia"],
  "pan-feng": ["Axe of Insanity"],
};

export const HERO_SKILL_RESPONSE_IDS: Record<string, Record<string, readonly string[]>> = {
  "cao-cao": { Entourage: ["cao_cao_hujia"] },
  "liu-bei": { Influencing: ["liu_bei_jijiang"] },
  "zhen-ji": { "Empress Dowager": ["zhen_ji_black_card_dodge"] },
  "guan-yu": { "God of War": ["guan_yu_red_card_attack"] },
  "zhao-yun": { Braveheart: ["zhao_yun_dodge_as_attack", "zhao_yun_attack_as_dodge"] },
  "hua-tuo": { "First Aid": ["hua_tuo_first_aid"] },
};

export const SERPENT_SPEAR_LABEL = cardDefinition("SerpentSpear").name;

export function conciseActionLabel(label: string) {
  return ({ "Play Attack": "Attack", "Play Dodge": "Dodge", "Play Negation": "Negate", "Use Serpent Spear": SERPENT_SPEAR_LABEL } as Record<string, string>)[label] ?? label;
}

export function stablePrecommitOwnerLabel(label: string) {
  return conciseActionLabel(label).replace(/^Use\s+/i, "").trim();
}

export function playTargetRejectionCopy(cardKind: CardKind, target: { id: string; name: string }, rejection: PlayTargetRejectionView | undefined) {
  const player = { id: target.id, name: target.name };
  if (!rejection) return verifiedPlayerCopy(["Target eligibility is unavailable. Refresh the game state before choosing."]);
  const cardName = cardDefinition(cardKind).name;
  if (rejection.code === "OUT_OF_RANGE" && Number.isFinite(rejection.distance) && Number.isFinite(rejection.range)) {
    const rangeName = cardKind === "Attack" ? "Attack" : cardName;
    return cardKind === "Attack"
      ? verifiedPlayerCopy(["Cannot attack ", player, ` — distance ${rejection.distance}; Attack range ${rejection.range}.`])
      : verifiedPlayerCopy([`Cannot use ${rangeName} on `, player, ` — distance ${rejection.distance}; ${rangeName} range ${rejection.range}.`]);
  }
  if (rejection.code === "NO_TARGETABLE_CARDS") return verifiedPlayerCopy([`Cannot use ${cardName} on `, player, " — no removable cards are available."]);
  if (rejection.code === "DUPLICATE_DELAYED_CARD") return verifiedPlayerCopy([`Cannot use ${cardName} on `, player, " — that card is already in their Judgement Zone."]);
  if (rejection.code === "TARGET_RESTRICTED") return verifiedPlayerCopy(["Cannot target ", player, ` with ${cardName} because of a target restriction.`]);
  if (rejection.code === "ACTION_UNAVAILABLE") return verifiedPlayerCopy([`Target selection for ${cardName} is unavailable right now.`]);
  return verifiedPlayerCopy(["Cannot target ", player, ` with ${cardName} right now.`]);
}

export function targetCardActionName(cardKind: "Dismantle" | "Steal") {
  return cardKind === "Dismantle" ? "Burning Bridge" : "Steal";
}

export function entourageAttackBlockMessage(proof: PresentationAttackDodgeResponse, players: readonly Player[]): string | undefined {
  if (!isEntourageDodgeFor(proof)) return undefined;
  const source = players.find((player) => player.id === proof.rootSourceId)?.name;
  const target = players.find((player) => player.id === proof.targetId)?.name;
  const helper = players.find((player) => player.id === proof.responseActorId)?.name;
  return source && target && helper
    ? `${source}'s ${PUBLIC_H4_CARD_KIND_REFERENCES.Attack} on ${target} was blocked by ${helper}'s ${PUBLIC_H4_CARD_KIND_REFERENCES.Dodge}.`
    : undefined;
}
