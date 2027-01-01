import { card, quote, setEquipment, setHand, setTurn, sql } from "./test-support.mjs";

export const lustFixtureHeroes = { owner: "diao-chan", first: "zhuge-liang", second: "zhang-fei", fourth: "sun-shangxiang" };

export function configureLust(game, { firstHero = "guan-yu", secondHero = "cao-cao", firstHand = [], secondHand = [], cost = card("Peach", "lust-cost") } = {}) {
  const [diao, first, second, fourth] = game.room.players;
  sql(`UPDATE players SET hero='diao-chan', hp=3, max_hp=3 WHERE id=${quote(diao.id)}`);
  sql(`UPDATE players SET hero=${quote(firstHero)}, hp=4, max_hp=4, alive=1 WHERE id=${quote(first.id)}`);
  sql(`UPDATE players SET hero=${quote(secondHero)}, hp=4, max_hp=4, alive=1 WHERE id=${quote(second.id)}`);
  sql(`UPDATE players SET hero='sun-shangxiang', hp=3, max_hp=3, alive=1 WHERE id=${quote(fourth.id)}`);
  setHand(diao.id, cost ? [cost] : [], 3, 3);
  setHand(first.id, firstHand, 4, 4);
  setHand(second.id, secondHand, 4, 4);
  setHand(fourth.id, [], 3, 3);
  for (const player of game.room.players) setEquipment(player.id, {});
  setTurn(game.code, diao.seat, "play");
  return { diao, first, second, fourth, cost };
}
