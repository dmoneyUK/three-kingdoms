import { expect, test } from "@playwright/test";

const API = "http://127.0.0.1:3137";
const card = (kind, id, suit = "♠") => ({ id, kind, suit, rank: "7" });

test.describe("protected ordinary defeat", () => {
  test("MATCH COMPLETE reveals the roles and closes play after every rescue is declined", async ({ page, request }) => {
    test.setTimeout(180_000);
    const created = await request.post(`${API}/__test/canonical`, {
      data: { action: "create-protected-lobby", hostName: "Protected victory browser" },
    });
    expect(created.status()).toBe(201);
    const { room: lobby, token } = await created.json();
    const code = lobby.code;
    const post = async (action, values = {}) => request.post(`${API}/api/rooms`, {
      data: { action, code, token, ...values },
    });
    const lobbyAction = async (action, values = {}) => {
      const response = await post(action, values);
      expect(response.status(), `protected lobby: ${action}`).toBe(200);
      return (await response.json()).room;
    };
    await lobbyAction("add_test_players", { count: 3, name: "Protected victory browser" });
    let room = await lobbyAction("enable_test_room");
    const seats = room.players.map(({ id, seat }) => ({ id, seat }));
    expect(seats).toHaveLength(4);
    await lobbyAction("configure_test_hands", {
      presetId: "custom", expectedRevision: 0,
      handsBySeat: Object.fromEntries(seats.map(({ seat }) => [seat, ["Attack", "Attack", "Attack", "Attack"]])),
    });
    room = await lobbyAction("start");
    const otherHeroes = ["huang-yueying", "lu-xun", "sun-shangxiang"];
    for (let index = 0; index < seats.length; index += 1) {
      const heroId = room.myRole === "Lord" ? "zhang-fei" : otherHeroes.shift();
      expect(Boolean(heroId && room.myHeroOptions.some((hero) => hero.id === heroId))).toBe(true);
      room = await lobbyAction("choose_hero", { heroId });
    }
    expect(room.status).toBe("playing");

    const read = async (viewerId) => {
      const query = new URLSearchParams({ code, token, testViewerId: viewerId });
      const response = await request.get(`${API}/api/rooms?${query}`, {
        headers: { "X-WTK-Read-Mode": "v1" },
      });
      expect(response.status(), "authorized protected viewer read").toBe(200);
      const view = await response.json();
      expect(view.meId === viewerId).toBe(true);
      return view;
    };
    const waitView = async (viewerId, predicate, label) => {
      let view;
      await expect.poll(async () => {
        view = await read(viewerId);
        return predicate(view);
      }, { timeout: 20_000, message: label }).toBe(true);
      return view;
    };
    const views = new Map();
    for (const { id } of seats) views.set(id, await read(id));
    const playerWithRole = (role) => seats.find(({ id }) => views.get(id).myRole === role);
    const lord = playerWithRole("Lord");
    const loyalist = playerWithRole("Loyalist");
    const enemies = [playerWithRole("Rebel"), playerWithRole("Spy")];
    expect(Boolean(lord && loyalist && enemies.every(Boolean))).toBe(true);

    const viewer = views.get(loyalist.id);
    expect(viewer.status).toBe("playing");
    expect(viewer.players.every((player) => player.role === (player.id === lord.id ? "Lord"
      : player.id === loyalist.id ? "Loyalist" : null) && player.handCards.length === 0)).toBe(true);
    const privateIds = seats.filter(({ id }) => id !== loyalist.id)
      .flatMap(({ id }) => views.get(id).myHand.map((held) => held.id));
    expect(privateIds.length > 0).toBe(true);
    const viewerJson = JSON.stringify(viewer);
    expect(privateIds.every((id) => !viewerJson.includes(id))).toBe(true);

    const payload = (view, values = {}) => {
      const windowId = view.currentAction?.sharedWindow?.windowId;
      return {
        ...values, testViewerId: view.meId,
        ...(windowId ? { windowId } : {}),
        context: { actionRevision: view.actionRevision, meId: view.meId, phase: view.phase,
          pendingKind: view.pending?.kind ?? null, actorId: view.actionPlayerId,
          ...(windowId ? { windowId } : {}) },
      };
    };
    const diagnosticActions = new Set([
      "draw", "play_card", "serpent_spear_attack", "end_turn", "discard_cards", "respond", "decline_response",
      "trigger", "decline_trigger", "preview_harvest", "choose_harvest", "choose_target_card",
      "choose_borrowed_sword_target", "start_response_timer", "start_rescue_timer", "give_peach", "skip_rescue", "advance_timers",
    ]);
    const diagnosticStatuses = new Set(["lobby", "heroes", "started", "playing", "finished"]);
    const diagnosticPhases = new Set([
      "draw", "draw-skip-play", "draw-skip-draw", "draw-skip-play-skip-draw", "play", "play-struck",
      "response", "dying", "resolving", "discard", "finished",
    ]);
    const diagnosticKinds = new Set([
      "harvest", "target_card", "borrowed_sword", "card_distribution", "deck_reorder", "response", "negation_window",
      "shared_response_window", "trigger", "dying", "turn", "none",
    ]);
    // Only IDs from the public Standard roster are eligible for diagnostic output.
    const publicHeroIds = new Set([
      "cao-cao", "simayi", "xiahou-dun", "zhang-liao", "xu-chu", "guo-jia", "zhen-ji", "yue-jin",
      "liu-bei", "guan-yu", "zhang-fei", "zhuge-liang", "zhao-yun", "ma-chao", "huang-yueying", "lady-gan",
      "sun-quan", "gan-ning", "lü-meng", "huang-gai", "zhou-yu", "daqiao", "lu-xun", "sun-shangxiang",
      "hua-tuo", "lü-bu", "diao-chan", "huaxiong", "gongsun-zan", "pan-feng", "yu-jin", "yuanshao",
      "yanliang-wenchou", "pangde",
    ]);
    const safeKind = (value, allowed) => value == null ? null : allowed.has(value) ? value : "OTHER";
    const boundedNumber = (value, max) => Number.isSafeInteger(value) && value >= 0 && value <= max ? value : null;
    const beforeActionEvidence = (view) => {
      const viewer = view.players?.find(({ id }) => id === view.meId);
      const turnSeat = boundedNumber(view.turnSeat, 7);
      const alive = (view.players ?? []).filter((player) => player.alive === true
        && boundedNumber(player.seat, 7) !== null).sort((a, b) => a.seat - b.seat);
      const current = turnSeat === null ? null : alive.find((player) => player.seat === turnSeat);
      const next = turnSeat === null ? null : alive.find((player) => player.seat > turnSeat) ?? alive[0];
      const publicSeat = (player) => player ? {
        seat: boundedNumber(player.seat, 7), hero: publicHeroIds.has(player.hero) ? player.hero : null,
      } : null;
      const handCount = Array.isArray(view.myHand) ? boundedNumber(view.myHand.length, 108) : null;
      const hp = Number.isSafeInteger(viewer?.hp) && viewer.hp >= -20 && viewer.hp <= 20 ? viewer.hp : null;
      return {
        status: safeKind(view.status, diagnosticStatuses), phase: safeKind(view.phase, diagnosticPhases),
        action: safeKind(view.currentAction?.kind, diagnosticKinds),
        legalActions: Array.isArray(view.currentAction?.legalActions)
          ? [...new Set(view.currentAction.legalActions.filter((entry) => diagnosticActions.has(entry)))].slice(0, 18) : [],
        turnSeat, viewerSeat: boundedNumber(viewer?.seat, 7),
        currentAlive: publicSeat(current), nextAlive: publicSeat(next), handCount, hp,
        handCountExceedsHp: handCount === null || hp === null ? null : handCount > hp,
        pendingKind: safeKind(view.pending?.kind, diagnosticKinds),
      };
    };
    const serverErrorCategory = async (response) => {
      try {
        const length = Number(response.headers()["content-length"]);
        if (Number.isFinite(length) && length > 4096) return { category: "OTHER", stale: null };
        const body = await response.body();
        if (body.length > 4096) return { category: "OTHER", stale: null };
        const parsed = JSON.parse(body.toString("utf8"));
        const error = parsed?.error;
        const category = error === "This protected turn ending is not supported." ? "PROTECTED_TURN_END_UNSUPPORTED"
          : error === "The turn could not be safely ended." ? "TURN_COULD_NOT_BE_SAFELY_ENDED"
          : error === "That action is stale. The table has advanced to the next actor." ? "STALE_CONTEXT"
          : error === "You have already drawn this turn." ? "ALREADY_DRAWN" : "OTHER";
        return { category, stale: typeof parsed?.stale === "boolean" ? parsed.stale : null };
      } catch {
        return { category: "OTHER", stale: null };
      }
    };
    const act = async (action, view, values = {}) => {
      expect(view.currentAction.legalActions.includes(action), `legal ${action}`).toBe(true);
      const before = beforeActionEvidence(view);
      const response = await post(action, payload(view, values));
      let after = null;
      if (action === "draw" && response.status() === 409) {
        try {
          const fresh = await read(view.meId);
          after = { status: safeKind(fresh.status, diagnosticStatuses), phase: safeKind(fresh.phase, diagnosticPhases),
            sameRevision: fresh.actionRevision === view.actionRevision, sameTurnSeat: fresh.turnSeat === view.turnSeat };
        } catch {
          after = { available: false };
        }
      }
      const failure = response.status() === 200 ? "" : ` ${JSON.stringify({
        http: response.status(), ...await serverErrorCategory(response),
        submittedAction: safeKind(action, diagnosticActions), before, after,
      })}`;
      expect(response.status(), `protected action: ${action}${failure}`).toBe(200);
      return response;
    };
    const lordAttacks = views.get(lord.id).myHand.filter((held) => held.kind === "Attack").map((held) => held.id);
    const loyalistAttacks = views.get(loyalist.id).myHand.filter((held) => held.kind === "Attack").map((held) => held.id);
    expect(lordAttacks.length).toBe(4);
    expect(loyalistAttacks.length).toBe(4);
    expect(views.get(lord.id).players.find(({ id }) => id === lord.id).hero).toBe("zhang-fei");

    const turnEvidence = (view) => ({
      status: view?.status ?? null, phase: view?.phase ?? null, action: view?.currentAction?.kind ?? null,
      legalActions: view?.currentAction?.legalActions ?? [], turnSeat: view?.turnSeat ?? null,
      viewerSeat: view?.players?.find(({ id }) => id === view.meId)?.seat ?? null,
      actorSeat: view?.players?.find(({ id }) => id === view.currentAction?.actorId)?.seat ?? null,
    });
    const initialLordView = await read(lord.id);
    const initialIsDraw = initialLordView.status === "playing" && initialLordView.phase?.startsWith("draw")
      && initialLordView.turnSeat === lord.seat && initialLordView.meId === lord.id && initialLordView.isMyTurn
      && initialLordView.isMyAction && initialLordView.currentAction?.actorId === lord.id
      && initialLordView.currentAction.legalActions.includes("draw");
    expect(Boolean(initialIsDraw), `initial Lord draw: ${JSON.stringify(turnEvidence(initialLordView))}`).toBe(true);
    const drawn = await (await act("draw", initialLordView)).json();
    const returned = drawn.room;
    const returnedInPlay = returned?.phase?.startsWith("play") && returned.meId === lord.id
      && returned.currentAction?.actorId === lord.id && returned.currentAction.legalActions.includes("play_card")
      && lordAttacks.every((id) => returned.myHand.some((held) => held.id === id && held.kind === "Attack"));
    expect(Boolean(returnedInPlay), `Lord draw response: ${JSON.stringify(turnEvidence(returned))}`).toBe(true);
    const lordView = await read(lord.id);
    const readInPlay = lordView.phase?.startsWith("play") && lordView.turnSeat === lord.seat
      && lordView.isMyTurn && lordView.isMyAction && lordView.currentAction?.actorId === lord.id
      && lordView.currentAction.legalActions.includes("play_card")
      && lordAttacks.every((id) => lordView.myHand.some((held) => held.id === id && held.kind === "Attack"));
    expect(Boolean(readInPlay), `authorized Lord play: ${JSON.stringify(turnEvidence(lordView))}`).toBe(true);

    await page.addInitScript(({ code, token }) => {
      localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name: "Protected victory browser" }));
    }, { code, token });
    await page.goto(`${API}/`);
    await expect(page.locator(".game-shell")).toBeVisible();
    const dock = page.locator(".local-player-dock");
    if (await dock.getAttribute("data-player-anchor") !== loyalist.id) {
      await page.getByTestId(`test-view-switch-${loyalist.id}`).click();
    }
    await expect(dock).toHaveAttribute("data-player-anchor", loyalist.id);
    await expect(dock.locator(".local-hero-role")).toHaveText("Loyalist");
    await expect(page.locator(".victory-banner")).toHaveCount(0);
    for (const enemy of enemies) {
      await expect(page.locator(`[data-player-anchor="${enemy.id}"] [data-public-role]`)).toHaveCount(0);
    }
    expect(await page.locator("[data-hand-card-id]").evaluateAll((nodes, privateIds) =>
      nodes.every((node) => !privateIds.includes(node.getAttribute("data-hand-card-id"))), privateIds)).toBe(true);

    let replay;
    const attackOnce = async (attacker, target, cardId, expectedHp) => {
      const attackerView = await waitView(attacker.id, (view) => view.currentAction.legalActions.includes("play_card"),
        "the attacker owns the current play phase");
      expect(attackerView.myHand.some((held) => held.id === cardId && held.kind === "Attack"),
        "the preset physical Attack remains in the attacker's hand").toBe(true);
      expect(attackerView.currentAction.playTargetEligibility?.some((entry) =>
        entry.cardId === cardId && entry.eligibleTargetIds.includes(target.id)),
      "the current action authorizes this exact Attack and target").toBe(true);
      expect(attackerView.players.find(({ id }) => id === target.id).hp).toBe(expectedHp);
      const values = { cardId, targetId: target.id };
      replay = payload(attackerView, values);
      await act("play_card", attackerView, values);
      const defense = await waitView(target.id, (view) => view.currentAction.legalActions.includes("decline_response"),
        "the target receives the real Dodge decision");
      await act("decline_response", defense);
      if (expectedHp > 1) {
        await waitView(target.id, (view) => view.players.find(({ id }) => id === target.id)?.hp === expectedHp - 1,
          "ordinary damage settles before the next Attack");
        return;
      }

      const rescue = await waitView(loyalist.id, (view) => view.currentAction.kind === "dying"
        && view.currentAction.legalActions.includes("skip_rescue")
        && view.presentationSnapshot.sharedResponseWindow?.expiryOwner === "canonical_server_v1", "protected shared rescue");
      expect(rescue.presentationSnapshot.sharedResponseWindow).toMatchObject({
        semantics: "PROVEN", mode: "DYING_PEACH", expiryOwner: "canonical_server_v1",
      });
      const skip = page.locator('[data-action-slot="decline"] button');
      await expect(skip).toBeEnabled();
      await skip.click();
      await waitView(loyalist.id, (view) => view.currentAction.sharedWindow?.locked === true, "viewer skipped rescue");
      for (const { id } of seats.filter(({ id }) => id !== loyalist.id)) {
        const responder = await read(id);
        if (responder.currentAction.legalActions.includes("skip_rescue")) await act("skip_rescue", responder);
      }
      await waitView(loyalist.id, (view) => view.players.find(({ id }) => id === target.id)?.alive === false,
        "ordinary defeat settles");
    };

    const mountedDrawStatuses = [];
    page.on("response", (response) => {
      const req = response.request();
      if (req.method() !== "POST" || new URL(req.url()).pathname !== "/api/rooms") return;
      const data = req.postDataJSON();
      if (data?.action === "draw" && data?.context?.meId === loyalist.id) mountedDrawStatuses.push(response.status());
    });
    let nonTargetTurns = 0;
    let advancementActions = 1;
    const advance = async (action, view, values = {}) => {
      expect(["draw", "end_turn", "discard_cards"].includes(action)).toBe(true);
      expect(advancementActions < 36, "turn advancement stays within 36 actions").toBe(true);
      advancementActions += 1;
      await act(action, view, values);
      if (action === "end_turn") {
        await waitView(view.meId, (next) => !next.isMyTurn || !next.phase?.startsWith("play"),
          "the ending seat leaves its play phase");
      }
    };
    const advanceToLoyalist = async (previous, attacksCompleted) => {
      const ending = await waitView(previous.id, (view) => view.isMyTurn
        && view.currentAction.legalActions.includes("end_turn"), "the previous seat may end its turn");
      await advance("end_turn", ending);
      for (let step = 0; step < 36; step += 1) {
        let seat;
        let view;
        await expect.poll(async () => {
          const table = await read(lord.id);
          if (table.status !== "playing" || table.turnSeat === null || table.pending
            || !(table.phase?.startsWith("draw") || table.phase?.startsWith("play") || table.phase === "discard")) return false;
          const currentSeat = seats.find((player) => player.seat === table.turnSeat);
          if (!currentSeat || !table.players.some((player) => player.id === currentSeat.id && player.alive)) return false;
          const current = await read(currentSeat.id);
          if (current.turnSeat !== currentSeat.seat || !current.isMyTurn || !current.isMyAction
            || !["draw", "end_turn", "discard_cards"].some((action) => current.currentAction.legalActions.includes(action))) return false;
          seat = currentSeat;
          view = current;
          return true;
        }, { timeout: 20_000, message: "the current living seat owns its legal turn action" }).toBe(true);
        const legal = view.currentAction.legalActions;
        if (seat.id === loyalist.id && legal.includes("end_turn")) {
          expect(mountedDrawStatuses).toEqual(Array(attacksCompleted + 1).fill(200));
          return;
        }
        if (seat.id === loyalist.id && legal.includes("draw")) {
          // The mounted viewer owns automatic Draw. Do not race it with an API submission.
          await waitView(loyalist.id, (next) => next.isMyTurn && next.phase?.startsWith("play")
            && next.currentAction.legalActions.includes("end_turn"), "mounted loyalist draws into play");
          continue;
        }
        if (legal.includes("draw")) {
          if (seat.id !== loyalist.id) {
            nonTargetTurns += 1;
            expect(nonTargetTurns <= 12, "non-target turns stay within 12").toBe(true);
          }
          await advance("draw", view);
        } else if (legal.includes("end_turn")) {
          await advance("end_turn", view);
        } else if (legal.includes("discard_cards")) {
          const player = view.players.find(({ id }) => id === seat.id);
          const count = Math.max(0, view.myHand.length - player.hp);
          const protectedIds = new Set(seat.id === loyalist.id ? loyalistAttacks.slice(attacksCompleted, 3) : []);
          const priority = (held) => held.kind !== "Attack" ? 0 : protectedIds.has(held.id) ? 2 : 1;
          const selected = [...view.myHand].sort((a, b) => priority(a) - priority(b)).slice(0, count);
          expect(selected.length === count && selected.every((held) => !protectedIds.has(held.id)),
            "exact discards preserve the remaining required preset Attacks").toBe(true);
          await advance("discard_cards", view, { cardIds: selected.map((held) => held.id) });
        } else {
          throw new Error("The current seat has no supported legal turn action.");
        }
      }
      throw new Error("The loyalist turn was not reached within the bounded rotation.");
    };

    const firstEnemy = enemies.find((enemy) => lordView.currentAction.playTargetEligibility?.some((entry) =>
      entry.cardId === lordAttacks[0] && entry.eligibleTargetIds.includes(enemy.id)));
    expect(Boolean(firstEnemy), "the Lord can reach a living opposing role").toBe(true);
    const secondEnemy = enemies.find(({ id }) => id !== firstEnemy.id);
    for (let hit = 0; hit < 3; hit += 1) {
      await test.step(`Lord Attack ${hit + 1} of 3`, () => attackOnce(lord, firstEnemy, lordAttacks[hit], 3 - hit));
    }
    for (let hit = 0; hit < 3; hit += 1) {
      await test.step(`Advance to loyalist turn ${hit + 1}`, () => advanceToLoyalist(hit === 0 ? lord : loyalist, hit));
      await test.step(`Loyalist Attack ${hit + 1} of 3`, () => attackOnce(loyalist, secondEnemy, loyalistAttacks[hit], 3 - hit));
    }

    const finished = await waitView(loyalist.id, (view) => view.status === "finished", "match completes");
    expect(finished.phase).toBe("finished");
    expect(finished.log.at(-1)).toBe("Lord and Loyalist victory! The match is over.");
    expect(finished.players.every((player) => Boolean(player.role))).toBe(true);
    await expect(page.getByText("MATCH COMPLETE", { exact: true })).toBeVisible();
    await expect(page.locator(".victory-banner b")).toHaveText("Lord and Loyalist victory");
    for (const { id } of seats.filter(({ id }) => id !== loyalist.id)) {
      const role = views.get(id).myRole;
      await expect(page.locator(`[data-player-anchor="${id}"] [data-public-role]`))
        .toHaveAttribute("data-public-role", role);
    }
    await expect(dock.locator(".local-hero-role")).toHaveText("Loyalist");
    await expect(page.locator('[data-console-surface="local-operation"] [data-action-slot] button:enabled')).toHaveCount(0);
    for (const { id } of seats) {
      const finalView = await read(id);
      expect(finalView.currentAction.kind).toBe("none");
      expect(finalView.currentAction.legalActions).toHaveLength(0);
      expect(finalView.isMyAction || finalView.isMyTurn).toBe(false);
    }
    const stale = await post("play_card", replay);
    expect([403, 409]).toContain(stale.status());
    expect((await read(loyalist.id)).status).toBe("finished");
  });
});

test("shared response expiry advances once without sending an automatic Pass", async ({ page, request }) => {
  const attack = card("Attack", "expiry-xiahou-attack");
  const dodge = card("Dodge", "expiry-zhang-dodge", "♣");
  const seeded = await request.post(`${API}/__test/seed-playing-game`, {
    data: { phase: "play", turnSeat: 2, deck: [card("Peach", "expiry-deck-peach")], players: [
      { name: "SIMAYI SILENT", role: "Renegade", hero: "simayi", hp: 4, maxHp: 4, hand: [] },
      { name: "CAO CAO", role: "Lord", hero: "cao-cao", hp: 4, maxHp: 4, hand: [] },
      { name: "XIAHOU DUN", role: "Rebel", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [attack] },
      { name: "ZHANG LIAO", role: "Loyalist", hero: "zhang-liao", hp: 4, maxHp: 4, hand: [dodge] },
    ] },
  });
  expect(seeded.ok()).toBeTruthy();
  const game = await seeded.json();
  const [silent, cao, source, winner] = game.players;

  const attacked = await request.post(`${API}/api/rooms`, { data: {
    action: "play_card", code: game.code, token: source.token, cardId: attack.id, targetId: cao.id,
  } });
  expect(attacked.ok()).toBeTruthy();
  const invoked = await request.post(`${API}/api/rooms`, { data: {
    action: "respond", code: game.code, token: cao.token, providerId: "cao_cao_hujia",
  } });
  expect(invoked.ok()).toBeTruthy();
  const opened = (await invoked.json()).room;
  const windowId = opened.currentAction.sharedWindow?.windowId;
  expect(windowId).toBeTruthy();
  const submitted = await request.post(`${API}/api/rooms`, { data: {
    action: "respond", code: game.code, token: winner.token, windowId, providerId: "card", cardId: dodge.id,
  } });
  expect(submitted.ok()).toBeTruthy();

  const actions = [];
  let expiryPostSeen;
  const expiryPost = new Promise((resolve) => { expiryPostSeen = resolve; });
  await page.route(`${API}/api/rooms`, async (route) => {
    const requestBody = route.request().method() === "POST" ? route.request().postDataJSON() : null;
    if (requestBody?.action === "advance_timers") {
      actions.push(requestBody.action);
      expiryPostSeen();
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    } else if (requestBody?.action) actions.push(requestBody.action);
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(({ code, token, name }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
  }, { code: game.code, token: silent.token, name: silent.name });
  await page.goto(`${API}/`);
  await expect(page.locator(".game-shell")).toBeVisible();
  const skip = page.locator('[data-action-slot="decline"] button');
  await expect(skip).toBeEnabled();

  await expect(expiryPost).resolves.toBeUndefined();
  await expect(page.locator(".console-guidance .decision-status")).toContainText("Waiting for window resolution.");
  await expect(skip).toBeDisabled();

  await expect.poll(async () => {
    const response = await request.get(`${API}/api/rooms?code=${game.code}&token=${silent.token}`);
    if (!response.ok()) return null;
    return (await response.json()).presentationSnapshot?.sharedResponseContributions?.at(-1)?.actorId ?? null;
  }, { timeout: 8_000 }).toBe(winner.id);
  expect(actions.filter((action) => action === "advance_timers")).toHaveLength(1);
  expect(actions).not.toContain("decline_response");
  expect(actions).not.toContain("skip_rescue");
  expect(actions).not.toContain("start_response_timer");
  expect(actions).not.toContain("start_rescue_timer");
  const winnerView = await request.get(`${API}/api/rooms?code=${game.code}&token=${winner.token}`);
  expect(winnerView.ok()).toBeTruthy();
  expect((await winnerView.json()).myHand.some((held) => held.id === dodge.id)).toBe(false);
});

test("a shared Dying Peach uses the legal private respond Confirm without an optimistic public card", async ({ page, request }) => {
  const peach = card("Peach", "shared-dying-peach-ui", "♥");
  const otherPeach = card("Peach", "shared-dying-peach-other", "♦");
  const attack = card("Attack", "shared-dying-attack");
  const seeded = await request.post(`${API}/__test/seed-playing-game`, { data: {
    phase: "play", turnSeat: 3, deck: [card("Dodge", "shared-dying-deck-dodge")], players: [
      { name: "HUANG GAI", role: "Lord", hero: "huang-gai", hp: 1, maxHp: 4, hand: [] },
      { name: "SIMA YI", role: "Loyalist", hero: "simayi", hp: 3, maxHp: 3, hand: [peach] },
      { name: "CAO CAO", role: "Rebel", hero: "cao-cao", hp: 4, maxHp: 4, hand: [otherPeach] },
      { name: "SOURCE", role: "Renegade", hero: "sun-quan", hp: 4, maxHp: 4, hand: [attack] },
    ],
  } });
  expect(seeded.ok()).toBeTruthy();
  const game = await seeded.json();
  const [dying, rescuer, silent, source] = game.players;
  const attacked = await request.post(`${API}/api/rooms`, { data: {
    action: "play_card", code: game.code, token: source.token, cardId: attack.id, targetId: dying.id,
  } });
  expect(attacked.ok()).toBeTruthy();
  const declined = await request.post(`${API}/api/rooms`, { data: { action: "decline_response", code: game.code, token: dying.token } });
  expect(declined.ok()).toBeTruthy();
  const before = await request.get(`${API}/api/rooms?code=${game.code}&token=${rescuer.token}`);
  expect(before.ok()).toBeTruthy();
  const beforeView = await before.json();
  expect(beforeView.currentAction.kind).toBe("dying");
  expect(beforeView.currentAction.legalActions).toContain("respond");
  const peachOption = beforeView.currentAction.options.find((option) => option.activation === "implicit"
    && option.satisfies === "peach" && option.selection?.type === "cards"
    && option.selection.min === 1 && option.selection.max === 1
    && option.selection.eligibleCardIds.includes(peach.id));
  expect(peachOption).toBeTruthy();
  const windowId = beforeView.currentAction.sharedWindow.windowId;

  const submittedActions = [];
  await page.route(`${API}/api/rooms`, async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      if (body?.action === "respond") submittedActions.push(body);
    }
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(({ code, token, name }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token, name }));
  }, { code: game.code, token: rescuer.token, name: rescuer.name });
  await page.goto(`${API}/`);
  await expect(page.locator(".game-shell")).toBeVisible();
  const peachButton = page.locator(`[data-hand-card-id="${peach.id}"] button.game-card`);
  const confirm = page.locator('[data-shared-dying-peach-confirm="true"]');
  await expect(peachButton).toBeEnabled();
  await expect(confirm).toBeVisible();
  await expect(confirm).toBeDisabled();
  await peachButton.click();
  await expect(peachButton).toHaveAttribute("aria-pressed", "true");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect.poll(() => submittedActions.length).toBe(1);
  expect(submittedActions[0]).toMatchObject({ action: "respond", context: { windowId }, providerId: peachOption.providerId, cardId: peach.id });
  await expect(page.getByText("Response submitted. Waiting for the window to resolve.", { exact: true })).toBeVisible();

  const lockedResponse = await request.get(`${API}/api/rooms?code=${game.code}&token=${rescuer.token}`);
  expect(lockedResponse.ok()).toBeTruthy();
  const locked = await lockedResponse.json();
  expect(locked.currentAction.sharedWindow).toMatchObject({ windowId, locked: true, choice: "intent" });
  expect(locked.myHand.some((held) => held.id === peach.id)).toBe(true);
  const publicCardIds = await page.locator("[data-public-card-journey-card-ids]").evaluateAll((nodes) => nodes.flatMap((node) => (node.getAttribute("data-public-card-journey-card-ids") ?? "").split(",")));
  expect(publicCardIds).not.toContain(peach.id);
  const silentResponse = await request.get(`${API}/api/rooms?code=${game.code}&token=${silent.token}`);
  expect(silentResponse.ok()).toBeTruthy();
  const spectator = await silentResponse.json();
  expect(spectator.presentationSnapshot.sharedResponseWindow).toEqual(locked.presentationSnapshot.sharedResponseWindow);
  expect(spectator.currentAction.sharedWindow).toMatchObject({ locked: false, choice: null });
  expect(JSON.stringify(spectator)).not.toContain(peach.id);
});

test("E05 mounted Home uses the accepted clock to close a shared decision without an automatic Pass", async ({ page, request }) => {
  const attack = card("Attack", "wp4e-clock-attack");
  const seeded = await request.post(`${API}/__test/seed-playing-game`, {
    data: { phase: "play", turnSeat: 2, players: [
      { name: "SIMA YI", role: "Renegade", hero: "simayi", hp: 4, maxHp: 4, hand: [] },
      { name: "CAO CAO", role: "Lord", hero: "cao-cao", hp: 4, maxHp: 4, hand: [] },
      { name: "XIAHOU DUN", role: "Rebel", hero: "xiahou-dun", hp: 4, maxHp: 4, hand: [attack] },
      { name: "ZHANG LIAO", role: "Loyalist", hero: "zhang-liao", hp: 4, maxHp: 4, hand: [card("Dodge", "wp4e-clock-dodge")] },
    ] },
  });
  expect(seeded.ok()).toBe(true);
  const { code, players: [viewer, lord, source] } = await seeded.json();
  const attacked = await request.post(`${API}/api/rooms`, {
    data: { action: "play_card", code, token: source.token, cardId: attack.id, targetId: lord.id },
  });
  expect(attacked.ok()).toBe(true);
  const opened = await request.post(`${API}/api/rooms`, {
    data: { action: "respond", code, token: lord.token, providerId: "cao_cao_hujia" },
  });
  expect(opened.ok()).toBe(true);
  const actualRead = await request.get(`${API}/api/rooms?${new URLSearchParams({ code, token: viewer.token })}`);
  expect(actualRead.ok()).toBe(true);
  const actual = await actualRead.json();
  const deadline = actual.presentationSnapshot?.sharedResponseWindow?.deadline;
  expect(deadline).toBeGreaterThan(actual.serverNow);

  const automaticPosts = [];
  const deadlineActions = new Set(["advance_timers", "decline_response", "skip_rescue", "start_response_timer", "start_rescue_timer"]);
  await page.route((url) => url.pathname === "/api/rooms", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: actual });
    const action = route.request().postDataJSON()?.action;
    if (deadlineActions.has(action)) automaticPosts.push(action);
    return route.fulfill({ status: 409, json: { error: "Controlled clock fixture records requests only" } });
  });
  await page.clock.install({ time: new Date(actual.serverNow) });
  await page.addInitScript(({ code, token }) => {
    localStorage.setItem("three-realms-session", JSON.stringify({ code, token }));
  }, { code, token: viewer.token });
  await page.goto(`${API}/`);
  const skip = page.locator('[data-action-slot="decline"] button');
  await expect(skip).toBeEnabled();

  // Supply only accepted instance/clock metadata at the same Store boundary
  // as the WP4-C browser proof. The Room is the actual authorized Worker DTO.
  expect(await page.evaluate(() => {
    const game = document.querySelector(".game-shell");
    const fiberKey = game && Object.keys(game).find((key) => key.startsWith("__reactFiber$"));
    let fiber = fiberKey ? game[fiberKey] : null;
    while (fiber && !fiber.memoizedProps?.roomSessionStore) fiber = fiber.return;
    const store = fiber?.memoizedProps.roomSessionStore;
    if (!store) return false;
    window.__wp4eClockStore = store;
    const { room, sessionView } = store.getPairedSnapshot();
    const scope = { ...sessionView, instance: "e".repeat(64), epoch: sessionView.epoch + 1 };
    store.setSession(scope);
    return store.publish(room, scope);
  })).toBe(true);
  await page.clock.setSystemTime(new Date(deadline + 60_000));
  await expect(skip).toBeEnabled();

  await page.evaluate((deadline) => {
    const store = window.__wp4eClockStore;
    const { epoch, instance, viewerId } = store.getPairedSnapshot().sessionView;
    store.setClock({
      epoch, instance, viewerId, generation: 0, serverEpochMs: deadline - 2_000,
      receivedMonotonicMs: performance.now(), rttMs: 5_000, validity: "valid",
    });
  }, deadline);
  await page.clock.fastForward(1_000);
  await expect(skip).toBeEnabled();
  await page.clock.fastForward(1_010);
  await expect(skip).toBeDisabled();
  await expect(page.locator(".console-guidance .decision-status")).toContainText("Waiting for window resolution.");
  expect(automaticPosts).toEqual([]);
});
