import { baseUrl } from "./harness.mjs";
import { assert, query, quote, state } from "./test-support.mjs";

// Only fixed stage names, bounded enums and counters leave this local trace.
export function protectedJudgementTrace() {
  const started = performance.now();
  let at = started, stage = "start", roomId = null;
  const elapsed = [];
  const phases = new Set(["lobby", "heroes", "draw", "play", "play-struck", "discard", "response", "resolving", "dying", "finished"]);
  const kinds = new Set(["trigger", "response", "dying", "card_distribution", "deck_reorder", "canonical_paid_checkpoint",
    "turn_end_checkpoint", "discard_turn_handoff", "negation_window", "shared_response_window"]);
  const operations = new Set(["f1.w10.judgement_record", "f1.w10.judgement_step", "f1.w10.judgement_destination",
    "f1.w10.judgement_resume", "f1.w04.transition", "f1.w05.play", "f1.phase_resume"]);
  const states = new Set(["registered", "committed", "no_effect", "sealed_uncommitted"]);
  const safe = (value, allowed) => allowed.has(value) ? value : value == null ? "none" : "other";
  return {
    mark(next) {
      const now = performance.now();
      elapsed.push(`${stage}:${Math.round(now - at)}ms`);
      stage = next; at = now;
    },
    bind(id) { roomId = id; },
    describe() {
      let phase = "unavailable", pending = "unavailable", counters = "unavailable", permit = "unavailable";
      try {
        if (roomId) {
          const row = JSON.parse(query(`SELECT json_object('phase',phase,'pending',json_extract(pending_json,'$.kind'))
            FROM rooms WHERE id=${quote(roomId)}`));
          phase = safe(row.phase, phases); pending = safe(row.pending, kinds);
          const c = JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
            'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through)
            FROM canonical_room_control WHERE room_uuid=${quote(roomId)}`));
          counters = [c.s, c.p, c.reserved, c.sealed, c.acked].map(n => Number.isSafeInteger(n) ? n : "other").join("/");
          const last = query(`SELECT json_object('kind',operation_kind,'state',state) FROM canonical_write_permit
            WHERE room_uuid=${quote(roomId)} ORDER BY sequence DESC LIMIT 1`);
          const p = last ? JSON.parse(last) : null;
          permit = p ? `${safe(p.kind, operations)}/${safe(p.state, states)}` : "none";
        }
      } catch { /* A failed diagnostic read must not replace the test failure. */ }
      return `stage=${stage} elapsed=${Math.round(performance.now() - at)}ms total=${Math.round(performance.now() - started)}ms `
        + `phase=${phase} pending=${pending} s/p/reserved/sealed/acked=${counters} permit=${permit} completed=${elapsed.join(",")}`;
    },
  };
}

// Real protected Test seats and physical cards. No fixture writes to game rows.
export async function protectedJudgementFixture(purpose, trace = null) {
  trace?.mark("fixture_create");
  const post = async (path, body) => {
    const response = await fetch(`${baseUrl}${path}`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: response.status, data: await response.json().catch(() => null) };
  };
  const created = await post("/__test/canonical", { action: "create-protected-lobby", hostName: `Judgement ${purpose}` });
  assert.equal(created.status, 201);
  const code = created.data.room.code, token = created.data.token;
  const uuid = query(`SELECT id FROM rooms WHERE code=${quote(code)}`);
  trace?.bind(uuid);
  const action = (name, values = {}) => post("/api/rooms", { action: name, code, token, ...values });
  const view = id => state(code, token, false, id);
  const act = async (name, id, values = {}) => {
    const current = await view(id);
    assert.equal(current.status, 200);
    return action(name, { ...values, context: {
      actionRevision: current.data.actionRevision, meId: id, phase: current.data.phase,
      pendingKind: current.data.pending?.kind ?? null, actorId: current.data.actionPlayerId,
    } });
  };
  trace?.mark("fixture_configure");
  assert.equal((await action("add_test_players", { count: 3, name: "Judgement" })).status, 200);
  assert.equal((await action("enable_test_room")).status, 200);
  const handsBySeat = { 0: Array(4).fill("Dismantle"),
    1: ["Attack", "Attack", "Dodge", "Peach"], 2: ["Attack", "Dodge", "Peach"], 3: ["Attack", "Dodge", "Peach"] };
  assert.equal((await action("configure_test_hands", { presetId: "custom", handsBySeat, expectedRevision: 0 })).status, 200);
  assert.equal((await action("start")).status, 200);
  trace?.mark("fixture_heroes");
  const roster = JSON.parse(query(`SELECT json_group_array(json_object('id',id,'seat',seat,'role',role))
    FROM (SELECT * FROM players WHERE room_id=${quote(uuid)} AND seat>=0 ORDER BY seat)`));
  assert.equal(roster.length, 4);
  const [sima, source, target] = roster;
  const heroes = purpose === "luoshen"
    ? ["simayi", "zhen-ji", "cao-cao", "guan-yu"]
    : ["simayi", "guo-jia", "xiahou-dun", "cao-cao"];
  while (query(`SELECT status FROM rooms WHERE id=${quote(uuid)}`) === "heroes") {
    const next = JSON.parse(query(`SELECT json_object('id',id,'seat',seat) FROM players WHERE room_id=${quote(uuid)}
      AND seat>=0 AND hero IS NULL ORDER BY CASE WHEN role='Lord' THEN 0 ELSE 1 END,seat LIMIT 1`));
    assert.ok(next);
    assert.equal((await act("choose_hero", next.id, { heroId: heroes[next.seat] })).status, 200);
  }
  const room = () => JSON.parse(query(`SELECT json_object('phase',phase,'seat',turn_seat,'epoch',turn_epoch,
    'pending',json(pending_json),'deck',json(deck_json),'discard',json(discard_json)) FROM rooms WHERE id=${quote(uuid)}`));
  const player = id => JSON.parse(query(`SELECT json_object('hp',hp,'alive',alive,'hand',json(hand_json))
    FROM players WHERE id=${quote(id)}`));
  const control = () => JSON.parse(query(`SELECT json_object('s',scheduling_revision,'p',projection_revision,
    'reserved',reserved_high,'sealed',sealed_through,'acked',acked_through) FROM canonical_room_control WHERE room_uuid=${quote(uuid)}`));
  const wait = async predicate => {
    const until = Date.now() + 20_000;
    do {
      const current = room(), c = control();
      if (current.phase !== "resolving" && c.acked === c.reserved && predicate(current)) return current;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < until);
    assert.fail("The protected Judgement did not reach its expected acknowledged state.");
  };
  const inventory = () => JSON.parse(query(`SELECT json_group_array(card_id) FROM (
    SELECT json_extract(c.value,'$.id') AS card_id FROM rooms r,json_each(r.deck_json)c WHERE r.id=${quote(uuid)}
    UNION ALL SELECT json_extract(c.value,'$.id') FROM rooms r,json_each(r.discard_json)c WHERE r.id=${quote(uuid)}
    UNION ALL SELECT json_extract(c.value,'$.id') FROM players p,json_each(p.hand_json)c WHERE p.room_id=${quote(uuid)}
    UNION ALL SELECT json_extract(c.value,'$.id') FROM players p,json_each(p.equipment_json)c WHERE p.room_id=${quote(uuid)}
    UNION ALL SELECT json_extract(c.value,'$.id') FROM players p,json_each(p.judgement_json)c WHERE p.room_id=${quote(uuid)}
  )`)).sort();
  // Advance real turns until the chosen seat owns its turn. A Lord with six
  // cards may need to discard before handing off.
  trace?.mark("fixture_turn");
  for (let i = 0; i < 12; i++) {
    const current = await wait(() => true);
    if (current.seat === source.seat) return { code, token, uuid, sima, source, target, room, player, control, wait, inventory, act, view };
    const actor = roster.find(p => p.seat === current.seat);
    assert.ok(actor);
    if (current.phase === "draw") assert.equal((await act("draw", actor.id)).status, 200);
    else if (current.phase === "play" || current.phase === "play-struck") assert.equal((await act("end_turn", actor.id)).status, 200);
    else if (current.phase === "discard") {
      const row = player(actor.id);
      assert.ok(row.hand.length > row.hp);
      assert.equal((await act("discard_cards", actor.id, { cardIds: row.hand.slice(0, row.hand.length - row.hp).map(c => c.id) })).status, 200);
    } else assert.fail("An unexpected protected turn-start decision blocked the fixture.");
  }
  assert.fail("The protected fixture did not reach the intended turn.");
}
