import {expect,test} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {normalizeRoomData} from '../../game/room-safety.js';
const API='http://127.0.0.1:3137';
const card=(kind,id)=>({kind,id,suit:'♠',rank:'7'});

test('§10.51 committed AOE Attack survives injected render failure and retries with GET only',async({page,request},testInfo)=>{
  test.setTimeout(90_000);
  const seeded=await request.post(`${API}/__test/seed-playing-game`,{data:{phase:'play',turnSeat:3,players:[
    {name:'Responder',hero:'sun-quan',role:'Lord',hp:4,maxHp:4,hand:[card('Attack','recovery-attack')]},
    {name:'Next',hero:'zhao-yun',role:'Loyalist',hp:4,maxHp:4,hand:[]},
    {name:'Third',hero:'simayi',role:'Rebel',hp:3,maxHp:3,hand:[]},
    {name:'Source',hero:'liu-bei',role:'Renegade',hp:4,maxHp:4,hand:[card('BarbarianInvasion','recovery-invasion')]},
  ]}});
  expect(seeded.ok(),await seeded.text()).toBeTruthy();
  const room=await seeded.json();const viewer=room.players[0],source=room.players[3];
  await page.setViewportSize({width:440,height:894});
  await page.addInitScript(({code,token})=>localStorage.setItem('three-realms-session',JSON.stringify({code,token})),{code:room.code,token:viewer.token});
  await page.goto(`${API}/`);await expect(page.locator('.game-shell')).toBeVisible();
  const played=await request.post(`${API}/api/rooms`,{data:{action:'play_card',code:room.code,token:source.token,cardId:'recovery-invasion'}});
  expect(played.ok(),await played.text()).toBeTruthy();
  for(const member of room.players){
    const current=await (await request.get(`${API}/api/rooms?code=${room.code}&token=${member.token}`)).json();
    if(!current.currentAction.negationWindowId)break;
    const passed=await request.post(`${API}/api/rooms`,{data:{action:'decline_response',code:room.code,token:member.token,context:{windowId:current.currentAction.negationWindowId}}});
    expect(passed.ok(),await passed.text()).toBeTruthy();
  }
  await expect(page.locator(".local-player-dock .console-guidance")).toContainText(/Attack/);
  await page.locator('[data-hand-card-id="recovery-attack"] .game-card').click();
  const confirm=page.locator('.local-player-dock [data-console-surface="local-operation"] button.primary');
  await expect(confirm).toBeEnabled();
  let attackPosts=0;page.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/api/rooms')){const body=req.postDataJSON();if(['respond','play_card'].includes(body.action)&&body.cardId==='recovery-attack')attackPosts++;}});
  const responsePromise=page.waitForResponse(res=>res.request().method()==='POST'&&res.request().postDataJSON()?.cardId==='recovery-attack');
  await confirm.click();const response=await responsePromise;
  expect(response.ok()).toBeTruthy();const committed=await response.json();
  expect(committed.room.timeline.some(event=>event.card?.id==='recovery-attack'&&event.action==='play')).toBe(true);
  expect(committed.room.presentationSnapshot.interaction.stage).toBe('NEGATION');
  expect(committed.room.pendingNegation.effectTargetId).toBe(room.players[1].id);
  // Controlled error-boundary injection, not a claim to reproduce the unknown owner exception.
  await page.evaluate(()=>{
    const element=document.querySelector('.game-shell');let fiber=element[Object.keys(element).find(key=>key.startsWith('__reactFiber$'))];
    while(fiber){const instance=fiber.stateNode;if(instance&&typeof instance.recover==='function'&&typeof instance.componentDidCatch==='function'){
      instance.componentDidCatch(new TypeError('controlled test render failure'),{componentStack:'\n at GameRoom (fixture source)'});return;
    }fiber=fiber.return;}throw new Error('No actual GameRoom error boundary found');
  });
  await expect(page.getByRole('button',{name:'Retry game screen',exact:true})).toBeVisible();
  const originalSession=await page.evaluate(()=>localStorage.getItem('three-realms-session'));
  expect(originalSession).toContain(viewer.token);
  const refreshed=page.waitForResponse(res=>res.request().method()==='GET'&&res.url().includes('/api/rooms?')&&res.ok());
  await page.getByRole('button',{name:'Retry game screen',exact:true}).click();await refreshed;
  await expect(page.locator('.game-shell')).toBeVisible();
  expect(await page.evaluate(()=>localStorage.getItem('three-realms-session'))).toBe(originalSession);
  expect(attackPosts).toBe(1);
  // Use the actual trace export from the error surface on a repeated controlled failure.
  await page.evaluate(()=>{
    const element=document.querySelector('.game-shell');let fiber=element[Object.keys(element).find(key=>key.startsWith('__reactFiber$'))];
    while(fiber){if(typeof fiber.stateNode?.componentDidCatch==='function'){fiber.stateNode.componentDidCatch(new Error('fixture repeated'),{componentStack:'\n at GameRoom (fixture)'});return;}fiber=fiber.return;}
  });
  const download=page.waitForEvent('download');await page.getByRole('button',{name:/Download.*trace/i}).click();
  const file=await download;const path=testInfo.outputPath('recovery-trace.json');await file.saveAs(path);
  const trace=JSON.parse(readFileSync(path,'utf8'));
  expect(trace.lifecycleEntries.some(entry=>entry.stage==='game-room-render-failure')).toBe(true);
  expect(trace.lifecycleEntries.some(entry=>entry.stage==='game-screen-retry')).toBe(true);
  expect(trace.lifecycleEntries.some(entry=>entry.stage==='game-session-retired'||entry.stage==='game-user-left')).toBe(false);
  expect(trace.finalRoomState.status).toBe('playing');
  expect(JSON.stringify(trace)).not.toContain(viewer.token);
  await page.getByRole('button',{name:'Leave game',exact:true}).click();
  expect(await page.evaluate(()=>localStorage.getItem('three-realms-session'))).toBeNull();
});

test("WP4-C mounted Home accepts a paired instance transition without the old private Hand", async ({ page, request }) => {
  const oldCardId = "wp4c-old-hand-equipment";
  const remainingCardId = "wp4c-current-hand-dodge";
  const seed = await request.post(`${API}/__test/seed-playing-game`, {
    data: { phase: "play", turnSeat: 0, players: [
      { name: "VIEWER", hero: "sun-quan", role: "Lord", hp: 4, maxHp: 4, hand: [
        card("ZhugeCrossbow", oldCardId), card("Dodge", remainingCardId),
      ] },
      { name: "SECOND", hero: "zhao-yun", role: "Loyalist", hp: 4, maxHp: 4, hand: [] },
      { name: "THIRD", hero: "simayi", role: "Rebel", hp: 3, maxHp: 3, hand: [] },
      { name: "FOURTH", hero: "liu-bei", role: "Renegade", hp: 4, maxHp: 4, hand: [] },
    ] },
  });
  expect(seed.ok()).toBe(true);
  const { code, players: [viewer] } = await seed.json();
  const query = new URLSearchParams({ code, token: viewer.token });
  const readRoom = async () => {
    const response = await request.get(`${API}/api/rooms?${query}`);
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const initial = await readRoom();
  await page.addInitScript(({ code, token }) => localStorage.setItem("three-realms-session", JSON.stringify({ code, token })), {
    code, token: viewer.token,
  });
  await page.route((url) => url.pathname === "/api/rooms", (route) => route.request().method() === "GET"
    ? route.fulfill({ json: initial }) : route.continue());
  await page.goto(`${API}/`);
  const oldHand = page.locator(`.local-hand-rail [data-hand-card-id="${oldCardId}"]`);
  const currentHand = page.locator(`.local-hand-rail [data-hand-card-id="${remainingCardId}"]`);
  await expect(oldHand).toBeVisible();

  const played = await request.post(`${API}/api/rooms`, { data: {
    action: "play_card", code, token: viewer.token, cardId: oldCardId,
  } });
  expect(played.ok(), await played.text()).toBe(true);
  const next = await readRoom();
  expect(next.meId).toBe(initial.meId);
  expect(next.code).toBe(initial.code);
  expect(next.myHand.map(({ id }) => id)).toEqual([remainingCardId]);

  // The real Worker supplies both authorized DTOs. Only the accepted Store
  // instance metadata is controlled here, since live negotiation stays off.
  const publishControlled = (room, instance, rememberGame) => page.evaluate(({ room, instance, rememberGame }) => {
    const game = document.querySelector(".game-shell");
    if (!game) throw new Error("GameRoom did not mount");
    const fiberKey = Object.keys(game).find((key) => key.startsWith("__reactFiber$"));
    let fiber = fiberKey ? game[fiberKey] : null;
    while (fiber && !fiber.memoizedProps?.roomSessionStore) fiber = fiber.return;
    const store = fiber?.memoizedProps.roomSessionStore;
    if (!store) throw new Error("GameRoom's RoomSessionStore was not found");
    if (rememberGame) window.__wp4cPreviousGame = game;
    const before = store.getPairedSnapshot().sessionView;
    const view = { ...before, instance, epoch: before.epoch + 1 };
    store.setSession(view);
    const cleared = store.getPairedSnapshot();
    const accepted = store.publish(room, view);
    const pair = store.getPairedSnapshot();
    return { accepted, cleared: cleared.room === null, paired: pair.sessionView.instance === instance && pair.room === room };
  }, { room, instance, rememberGame });
  const expected = { accepted: true, cleared: true, paired: true };
  expect(await publishControlled(normalizeRoomData(initial), "a".repeat(64), false)).toEqual(expected);
  await expect(oldHand).toBeVisible();
  expect(await publishControlled(normalizeRoomData(next), "b".repeat(64), true)).toEqual(expected);
  await expect(oldHand).toHaveCount(0);
  await expect(currentHand).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.querySelector(".game-shell") !== window.__wp4cPreviousGame)).toBe(true);
});

test.describe("UX-11 protected room switch", () => {
  test("a late authorized room read cannot restore the departed player's session", async ({ page, request }) => {
    test.setTimeout(150_000);
    const post = async (data) => {
      const response = await request.post(`${API}/api/rooms`, { data });
      expect(response.status()).toBeLessThan(300);
      return response.json();
    };
    const create = async (hostName) => {
      const response = await request.post(`${API}/__test/canonical`, {
        data: { action: "create-protected-lobby", hostName },
      });
      expect(response.status()).toBe(201);
      const { token, room } = await response.json();
      const members = [{ token, id: room.meId }];
      for (const name of ["Guest One", "Guest Two"]) {
        const joined = await post({ action: "join", code: room.code, name });
        members.push({ token: joined.token, id: joined.room.meId });
      }
      return { code: room.code, members };
    };
    const read = async (code, token) => {
      const query = new URLSearchParams({ code, token });
      const response = await request.get(`${API}/api/rooms?${query}`);
      expect(response.status()).toBe(200);
      return response.json();
    };
    const join = async (code) => {
      await expect(page.getByPlaceholder("Enter your name")).toBeVisible();
      await page.getByPlaceholder("Enter your name").fill("Cross-room player");
      await page.getByPlaceholder("ABCDE").fill(code);
      const joined = page.waitForResponse((response) => response.request().method() === "POST"
        && new URL(response.url()).pathname === "/api/rooms"
        && response.request().postDataJSON()?.action === "join");
      await page.getByRole("button", { name: "Join Game", exact: true }).click();
      const response = await joined;
      expect(response.status()).toBe(201);
      const result = await response.json();
      await expect(page.locator(".lobby-shell")).toBeVisible();
      return { token: result.token, viewerId: result.room.meId };
    };
    const startAndSelect = async (game, viewer, selectInBrowser) => {
      const browserReads = [];
      const record = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
      const roomStatus = (value) => ["lobby", "heroes", "started", "playing", "finished"].includes(value) ? value : null;
      const actionKind = (value) => ["none", "turn", "response", "trigger", "dying", "target_card",
        "harvest", "borrowed_sword", "discard", "card_distribution", "deck_reorder"].includes(value) ? value : null;
      const observeRead = async (response) => {
        const url = new URL(response.url());
        if (response.request().method() !== "GET" || url.pathname !== "/api/rooms"
          || url.searchParams.get("code") !== game.code || browserReads.length >= 4) return;
        const requestHeaders = response.request().headers();
        const headers = response.headers();
        const mediaType = (headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
        const entry = { http: response.status(),
          content: !mediaType ? "missing" : mediaType === "application/json" || mediaType.endsWith("+json")
            ? "json" : mediaType === "text/html" ? "html" : "other",
          trace: url.searchParams.has("uxTraceId"), viewer: url.searchParams.has("testViewerId"),
          requestV1: requestHeaders["x-wtk-read-mode"] === "v1", responseV1: headers["x-wtk-read-mode"] === "v1",
          responseClock: Boolean(headers["x-wtk-server-now"]), responseInstance: Boolean(headers["x-wtk-room-instance"]),
          parse: "pending", keys: [], shape: null, flatStatus: null, roomStatus: null,
          sameViewer: false, action: null, mine: false, hasHand: false };
        browserReads.push(entry);
        let bytes;
        try { bytes = await response.body(); }
        catch { entry.parse = "unavailable"; return; }
        if (!bytes.length) { entry.parse = "empty"; return; }
        let body;
        try { body = JSON.parse(bytes.toString("utf8")); }
        catch { entry.parse = "invalid_json"; return; }
        entry.parse = body === null ? "null" : Array.isArray(body) ? "array"
          : record(body) ? "object" : "scalar";
        if (!record(body)) return;
        const allowedKeys = ["status", "room", "meId", "myHand", "currentAction", "serverNow", "attackDodgeUxTrace", "error"];
        entry.keys = allowedKeys.filter((key) => Object.hasOwn(body, key));
        const flat = Object.hasOwn(body, "status") || Object.hasOwn(body, "meId");
        const nested = record(body.room);
        entry.shape = flat && nested ? "flat_and_room" : flat ? "flat" : nested ? "room" : "other";
        entry.flatStatus = roomStatus(body.status);
        entry.roomStatus = nested ? roomStatus(body.room.status) : null;
        const room = flat ? body : nested ? body.room : null;
        entry.sameViewer = room?.meId === viewer.viewerId;
        entry.action = actionKind(room?.currentAction?.kind);
        entry.mine = room?.isMyAction === true;
        entry.hasHand = Array.isArray(room?.myHand) && room.myHand.length > 0;
      };
      page.on("response", observeRead);
      let failureStage = "start";
      let apiEvidence = null;
      try {
        await post({ action: "start", code: game.code, token: game.members[0].token });
        failureStage = "hero_selection";
        const members = [...game.members, { token: viewer.token, id: viewer.viewerId }];
        for (let i = 0; i < members.length; i++) {
          const hostView = await read(game.code, game.members[0].token);
          const actor = members.find(({ id }) => id === hostView.actionPlayerId);
          expect(Boolean(actor && hostView.status === "heroes"), "a real authorized hero selector must exist").toBe(true);
          const actorView = await read(game.code, actor.token);
          expect(Boolean(actorView.meId === actor.id && actorView.isMyAction && actorView.myHeroOptions.length),
            "the selector must have its own authorized candidates").toBe(true);
          if (selectInBrowser && actor.id === viewer.viewerId) {
            await expect(page.getByRole("button", { name: /^Select / }).first()).toBeVisible({ timeout: 20_000 });
            await page.getByRole("button", { name: /^Select / }).first().click();
            const chosen = page.waitForResponse((response) => response.request().method() === "POST"
              && new URL(response.url()).pathname === "/api/rooms"
              && response.request().postDataJSON()?.action === "choose_hero");
            await page.getByRole("button", { name: /^Confirm / }).click();
            expect((await chosen).status()).toBe(200);
          } else {
            await post({ action: "choose_hero", code: game.code, token: actor.token, heroId: actorView.myHeroOptions[0].id });
          }
        }
        failureStage = "viewer_read";
        const playing = await read(game.code, viewer.token);
        apiEvidence = { status: roomStatus(playing.status), sameViewer: playing.meId === viewer.viewerId,
          hasHand: Array.isArray(playing.myHand) && playing.myHand.length > 0,
          action: actionKind(playing.currentAction?.kind) };
        failureStage = "viewer_authority";
        expect(Boolean(playing.status === "playing" && playing.meId === viewer.viewerId
          && Array.isArray(playing.myHand) && playing.myHand.length > 0),
        "the viewer's authorized playing read must contain their own hand").toBe(true);
        const deadline = Date.now() + 20_000;
        failureStage = "game_mount";
        await expect(page.locator(".game-shell")).toBeVisible({ timeout: 20_000 });
        failureStage = "hand_mount";
        await expect(page.locator(".local-hand-rail [data-hand-card-id]").first())
          .toBeVisible({ timeout: Math.max(1, deadline - Date.now()) });
      } catch (error) {
        const scope = await mountedScope().catch(() => null);
        const mounted = { present: Boolean(scope), paired: scope?.paired === true,
          sameRoom: scope?.code === game.code, sameViewer: scope?.viewer === viewer.viewerId,
          clockInScope: scope?.clockInScope === true, hasHand: Boolean(scope?.handIds?.length),
          hasActionActor: Boolean(scope?.actionActor) };
        throw new Error(`Playing mount diagnostic: ${JSON.stringify({ failureStage, apiEvidence, browserReads, mounted })}`, { cause: error });
      } finally {
        page.off("response", observeRead);
      }
    };
    // Read the mounted store only; never write a fixture into the client.
    const mountedScope = () => page.evaluate(() => {
      const shell = document.querySelector(".game-shell");
      if (!shell) return null;
      const key = Object.keys(shell).find((name) => name.startsWith("__reactFiber$"));
      let fiber = key ? shell[key] : null;
      while (fiber && !fiber.memoizedProps?.roomSessionStore) fiber = fiber.return;
      const store = fiber?.memoizedProps?.roomSessionStore;
      if (!store) return null;
      const { room, sessionView } = store.getPairedSnapshot();
      const clock = store.getClockSnapshot();
      return { code: room?.code, viewer: room?.meId, epoch: sessionView.epoch,
        paired: room?.code === sessionView.roomCode && room?.meId === sessionView.viewerId,
        clockInScope: !clock || (clock.epoch === sessionView.epoch && clock.viewerId === sessionView.viewerId
          && clock.instance === sessionView.instance),
        actionActor: room?.currentAction?.actorId ?? null,
        handIds: room?.myHand?.map((card) => card.id) ?? [] };
    });

    const a = await create("Room A Host");
    const b = await create("Room B Host");
    await page.goto(`${API}/`);
    const viewerA = await join(a.code);
    await startAndSelect(a, viewerA, false);
    const before = await mountedScope();
    expect(Boolean(before?.paired && before.code === a.code && before.viewer === viewerA.viewerId
      && before.handIds.length > 0), "room A's real private hand and session must be mounted").toBe(true);

    let release;
    const released = new Promise((resolve) => { release = resolve; });
    let captured;
    let captureError;
    const held = new Promise((resolve, reject) => { captured = resolve; captureError = reject; });
    let finished;
    const delivered = new Promise((resolve) => { finished = resolve; });
    let armed = true;
    await page.route((url) => url.pathname === "/api/rooms" && url.searchParams.get("code") === a.code,
      async (route) => {
        if (!armed || route.request().method() !== "GET") return route.continue();
        armed = false;
        try {
          const requestUrl = new URL(route.request().url());
          const requestAuthorized = requestUrl.searchParams.get("code") === a.code
            && requestUrl.searchParams.get("token") === viewerA.token
            && requestUrl.searchParams.get("testViewerId") === viewerA.viewerId;
          const response = await route.fetch();
          const raw = await response.json().catch(() => null);
          const wrapped = Boolean(raw && typeof raw === "object" && !Array.isArray(raw)
            && raw.room && typeof raw.room === "object" && raw.attackDodgeUxTrace
            && typeof raw.attackDodgeUxTrace === "object");
          const flat = Boolean(raw && typeof raw === "object" && !Array.isArray(raw)
            && typeof raw.code === "string" && typeof raw.status === "string" && !("room" in raw));
          const body = wrapped ? raw.room : flat ? raw : null;
          const headers = response.headers();
          const negotiated = headers["x-wtk-read-mode"] === "v1";
          const serverTime = Number(headers["x-wtk-server-now"]);
          captured({ status: response.status(), requestAuthorized, shape: wrapped ? "trace" : flat ? "flat" : "unknown",
            clockValid: !negotiated || Boolean(headers["x-wtk-room-instance"] && Number.isSafeInteger(serverTime) && serverTime > 0),
            sameViewer: body?.meId === viewerA.viewerId, sameRoom: body?.code === a.code,
            hasHand: Array.isArray(body?.myHand) && body.myHand.length > 0 });
          await released;
          try {
            await route.fulfill({ response });
            finished("fulfilled");
          } catch (error) {
            if (!route.request().failure()) throw error;
            finished("cancelled");
          }
        } catch (error) {
          captureError(error);
          finished("error");
          await route.abort().catch(() => {});
        }
      });
    try {
      const heldEvidence = await held;
      expect(["flat", "trace"], "the held response must have a known room shape").toContain(heldEvidence.shape);
      expect(heldEvidence, "the held response must be a real authorized A read").toMatchObject({
        status: 200, requestAuthorized: true, sameViewer: true, sameRoom: true, clockValid: true, hasHand: true,
      });
      await page.getByRole("button", { name: "System menu" }).click();
      page.once("dialog", (dialog) => dialog.accept());
      await page.getByRole("button", { name: "Exit Game" }).click();
      await expect(page.getByPlaceholder("Enter your name")).toBeVisible();
      const viewerB = await join(b.code);
      const negotiatedB = page.waitForResponse((response) => response.request().method() === "GET"
        && new URL(response.url()).pathname === "/api/rooms"
        && new URL(response.url()).searchParams.get("code") === b.code
        && response.status() === 200 && response.headers()["x-wtk-room-instance"]);
      const bRead = await negotiatedB;
      expect(Boolean(bRead.headers()["x-wtk-server-now"]), "B lobby must use its own server clock").toBe(true);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("three-realms-session") ?? "{}").code)).toBe(b.code);
      release();
      expect(["fulfilled", "cancelled"]).toContain(await delivered);
      await expect(page.locator(".lobby-shell")).toBeVisible();
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("three-realms-session") ?? "{}").code)).toBe(b.code);
      await startAndSelect(b, viewerB, true);
      const after = await mountedScope();
      expect(Boolean(after?.paired && after.code === b.code && after.viewer === viewerB.viewerId
        && after.epoch !== before.epoch && after.clockInScope && after.handIds.length > 0
        && after.handIds.every((id) => !before.handIds.includes(id))
        && (!after.actionActor || after.actionActor !== viewerA.viewerId)),
      "B's real hand, action and clock scope must remain separate from A").toBe(true);
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
    }
  });
});
