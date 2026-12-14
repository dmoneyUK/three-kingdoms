# AI Architect F1 — detailed shared foundation contract (F1.9)
 
**F1.10/F1.10.1 normative mechanism; GPP_SHARED_PROOF_ACCEPTED (bounded local proof); F1.12 production leaves govern delivery.** [GPP ADR-007 §§13–14](https://github.com/dmoneyUK/three-kingdoms/blob/21d7e8c30568e0060d3a0e759fcaa2005ad3cef6/docs/GPP_READ_WRITE_ARCHITECTURE.md) and [F1.17](AI_PLAYER_ARCHITECT_ENGINEERING_AUTONOMY.md) override historical proposal/procedure wording. §§2–9 are original mechanism context, superseded where §§12–15/17 or F1.12 refine them; use exact immutable leaf contracts. §1 source anchors are historical. Proof-only §10/11/16 archived; §16.2 retained for fixture/read/recovery reference, not active proof work. Phase authorization and actual status in [Design](AI_PLAYER_DESIGN.md) and [Manager Roadmap](AI_PLAYER_ROADMAP.md). No proof replay, activation or new authority. All production leaf tests, including BASE-01C D01–06, remain mandatory. Full pre-cleanup contract [@4246133f](https://github.com/dmoneyUK/three-kingdoms/blob/4246133fb20d35e906fa8438cee8ba1c0ae036e6/docs/AI_PLAYER_F1_FOUNDATION_CONTRACT.md).

## 1. Accepted-source delta and scope

Main ecd92ce57a824fca1ddef15af2f7cc53bd5fa59c; AI observed 6a97e55a60e23a87ece67a64c5778adf6fe20e97. PR13 c560ac30 (D100/D101) and PR16 51c44968 (A1) are closed. Main PR16 push 48834141674: four jobs success incl deploy (job150161777418; no fresh cloud read/version claim). Main since PR13 has UX3 U1/U2 (inert cache and legacy interpretation), A1 diagnostics and docs; no route/schema/migration writer delta in compare. Main since PR16 changes only GPP Status/Handover. AI ahead132/behind8, merge-base712262b3; safe normal Main sync at next authorized unit, verify accepted patch equivalence, no standalone sync. Latest Issue9 visible comment [7623429481](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7623429481) is F1 submission, not GPP approval; previous GPP C01–08 design direction and PD rules accepted (Matrix §9), literal v0.6–0.8 drafts unverified.

Pinned actual [route.ts](https://github.com/dmoneyUK/three-kingdoms/blob/ecd92ce57a824fca1ddef15af2f7cc53bd5fa59c/app/api/rooms/route.ts) blob 01efb0ef6c947bb69de1841f76beddb92248cbde, 16384 lines. W01 create11416/join11443; W02 all-Bot11599/stop11616/add-remove12620; W19 ready12742; W16 heartbeat12731; W03 beginMatch5699/final selected5932/choose15198; W08 Negation7553/shared10364; W06 commitCanonicalResponse10436; W10 checkpoint5063; W12 finishIfWon4384/defeat6656/advanceDefeat5515/continueAfterDefeat6518/rescue6840/expiry6867; W13 beginTurn4891/commitTurn4988; W09/11 group9272, resumeStratagem7980; drawCards3229. Reuse [W05/06/10/11](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7593296532), [W07/08/13/15](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7593467632), [W01/03/12/17](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7593727233), D102.3–7 and PD01–16; do not rerun the 390/66 inventory. Actual D101 Judgement effective stage must be preserved, not reverted to pre-PR13 code. Later operation ports require exact source-bound expansion of the existing nested branch registry (see §8); no blanket authorization.

Actual [schema](https://github.com/dmoneyUK/three-kingdoms/blob/ecd92ce57a824fca1ddef15af2f7cc53bd5fa59c/db/schema.ts) 43e3a348; actual production 0007 adds last_activity_at and touches it on playing room state UPDATE; 0004 scoped audit trigger logs pending before/after privately. Existing Drizzle schema alone is not full physical inventory. [read-snapshot.ts](https://github.com/dmoneyUK/three-kingdoms/blob/ecd92ce57a824fca1ddef15af2f7cc53bd5fa59c/app/api/rooms/read-snapshot.ts) c9b60b4c; three-statement batch reads room, players, own credential-scoped current submissions; resolves test viewer separately. [private-response-window-store.ts](https://github.com/dmoneyUK/three-kingdoms/blob/ecd92ce57a824fca1ddef15af2f7cc53bd5fa59c/app/api/private-response-window-store.ts) currently INSERT OR IGNORE; protected path replaces only that seam, not legacy. DO BotProgressAlarm worker/bot-progress-do.ts 44e0afa2 (class702, fetch1175, alarm2158), driver c4681c41, index 008920cf queue173 and test-only gates. Preserve D100 ordinal/final grace and A1 diagnostics. No fake Bot Work.

## 2. Typed boundary and exact outcome

Proposed new internal modules under app/api/rooms/canonical/ (types.ts, sql.ts, writer.ts, permit-store.ts, registry.ts, read-control.ts); later worker/canonical-permit-state.ts and worker/canonical-continuation.ts integrate only existing BotProgressAlarm and queue owner. No public generic endpoint, DB proxy, arbitrary statement list, second scheduler or private data in logs. For local proof initially place exact same SQL/type functions under tests/fixtures/f1/ (not mounted in production); when accepted, move the single implementation to the modules above, delete proof duplicates. Registry is a closed discriminated union of fixed operation ID and validated typed arguments; executor internal, operation builders are code not client inputs. Bind all values; fixed SQL and finite identifiers. All counter values safe nonnegative integer, checked both TS and database; overflow fails closed, no wrap. Existing ActionRevision remains independently checked and unchanged.

```ts
type Fence = {roomUuid:string; protocol:1; expectedS:number;
  status:string; phase:string|null; turnEpoch:number; pendingJson:string|null};
type Principal =
 | {kind:"member"; playerId:string; credentialHash:string; requestedViewerId?:string}
 | {kind:"join"; newPlayerId:string; newCredentialHash:string}
 | {kind:"bot"; botId:string; decisionId:string; actionRevision:string; leaseToken:string; attempt:number; roomLeaseToken:string}
 | {kind:"server"; obligationId:string; generation:number; domainLease?:string};
type Permit = {roomUuid:string; sequence:number; mutationId:string; intentDigest:string; operationKind:OperationKind};
type Outcome =
 | {kind:"committed"; permit:Permit; s:number; p:number; effectId:string}
 | {kind:"no_effect"; permit:Permit; s:number; p:number; reason:"identical"|"conflict"|"closed"|"stale"|"denied"|"cancelled"}
 | {kind:"sealed_uncommitted"; permit:Permit}
 | {kind:"retired_unknown"; roomUuid:string; sequence:number}
 | {kind:"unknown"; permit:Permit}
 | {kind:"blocked"; code:string};
```

Selected conservative mask real canonical effect S+1/P+1, at most once per stage including any private active submission, turn/checkpoint and grants. No proposed P-only exemptions; O-only heartbeat and pure Work/lease/rate bookkeeping have exact separate guards, S/P zero unless canonical lifecycle effect. Same-value game updates prohibited; explicit test_hand_config_revision bump remains real effect. S safe max and P safe max checked before physical writes and again at revision CAS. UUID is rooms.id, never room code. Build immutable normalized intent once from coherent primary D1 snapshot, digest SHA256 over length-prefixed domain "wtk-f1-intent-v1", operation ID, room UUID, mutation ID, normalized semantic inputs incl chosen RNG/card IDs, principal nonsecret identity and fence (not token/hash); sorted object keys, ordered arrays, preserve null, reject undefined/nonfinite, no client digest. Reconstruct exact immutable plan only within retained live attempt; on crash with no private plan seal, do not re-evaluate randomness or replay. Raw plan and credential request-local, not in DO ledger. IDs and reason sanitized; no receipt returned in public DTO. Retired receipt is not proof of effect. A brand-new HTTP command is not a stable retry of old request; no automatic cross-HTTP replay or create dedup promise.

Member: current players.room_id/id/hash, actual host and controlled seat set incl host grant, current operation actor/role/options/turn/pending/current ActionRevision. For selected session actor verify deterministic first ordered seat or explicit currently controlled viewer, not arbitrary actor supplied by body. Bot: genuine controller_type bot/non-test + current Work claimed decision/actionRevision/attempt/leaseToken/lease_until>serverNow and current bot_room_scheduler room lease, plus domain authority. Server: private existing room DO identity, registered exact permit, current checkpoint/window/effect/epoch/S, existing domain settlement lease where applicable. No new generic server lease or fake Bot ID. Join is only W01.join, no previous grant, current lobby/non-test/capacity/seat. Exact same-snapshot pre-read is a planning aid; all mutable dependencies including auth are reasserted at D1 serialization. Environment flags server-only. D1 native DB binding primary (no unconstrained Sessions replica); use one batch per atomic effect. No BEGIN/COMMIT or read-after-write JS assertion. [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/) describes transactional behavior, but actual WTK local runtime proof still required.

## 3. Selected additive schema and exact guard SQL

This selects and incorporates the literal v0.6/0.8 candidate with the initialization latch from v0.7, not acceptance of old evidence. Use these exact statements in temporary local proof SQL only once authorized; do not add formal migration or execute now. Names/constraints may be changed only by Architect revision after real counterexample/GPP decision. No room FK for control (precreate scope), permit FK noncascade, scratch ordinary table. No initial protected room physical delete or retired transition in first rollout (terminal gameplay retains active control for authorized reads). No orphan active control, no protocol0 control, no UUID reuse. DB guard is defense-in-depth against old accidental writers, not hostile arbitrary privileged SQL. Only canonical executor can write control/permit/scratch. Assert no committed scratch anywhere for requested room; block on corruption, never silently clean. Read and register fail closed for unsupported/missing/disagreeing control; no P=0 fallback.

```sql
ALTER TABLE rooms ADD COLUMN write_protocol INTEGER NOT NULL DEFAULT 0
 CHECK(typeof(write_protocol)='integer' AND write_protocol IN(0,1));
CREATE TABLE canonical_room_control (
 room_uuid TEXT PRIMARY KEY NOT NULL,
 protocol INTEGER NOT NULL CHECK(typeof(protocol)='integer' AND protocol=1),
 lifecycle TEXT NOT NULL CHECK(lifecycle IN ('bootstrap','active','retired')),
 scheduler_initialized INTEGER NOT NULL DEFAULT 0 CHECK(typeof(scheduler_initialized)='integer' AND scheduler_initialized IN (0,1)),
 scheduling_revision INTEGER NOT NULL DEFAULT 0 CHECK(typeof(scheduling_revision)='integer' AND scheduling_revision BETWEEN 0 AND 9007199254740991),
 projection_revision INTEGER NOT NULL DEFAULT 0 CHECK(typeof(projection_revision)='integer' AND projection_revision BETWEEN 0 AND 9007199254740991),
 reserved_high INTEGER NOT NULL DEFAULT 0 CHECK(typeof(reserved_high)='integer' AND reserved_high BETWEEN 0 AND 9007199254740991),
 sealed_through INTEGER NOT NULL DEFAULT 0 CHECK(typeof(sealed_through)='integer' AND sealed_through BETWEEN 0 AND reserved_high),
 acked_through INTEGER NOT NULL DEFAULT 0 CHECK(typeof(acked_through)='integer' AND acked_through BETWEEN 0 AND sealed_through),
 CHECK(reserved_high-acked_through<=32),
 CHECK(scheduler_initialized=1 OR reserved_high=0),
 CHECK(lifecycle<>'bootstrap' OR (scheduler_initialized=0 AND scheduling_revision=0 AND projection_revision=0 AND reserved_high=0))
);
CREATE TABLE canonical_write_permit (
 room_uuid TEXT NOT NULL REFERENCES canonical_room_control(room_uuid),
 sequence INTEGER NOT NULL CHECK(typeof(sequence)='integer' AND sequence BETWEEN 1 AND 9007199254740991),
 mutation_id TEXT NOT NULL CHECK(length(mutation_id) BETWEEN 1 AND 128),
 intent_digest TEXT NOT NULL CHECK(length(intent_digest)=64 AND intent_digest NOT GLOB '*[^0-9a-f]*'),
 operation_kind TEXT NOT NULL CHECK(length(operation_kind) BETWEEN 1 AND 96),
 state TEXT NOT NULL CHECK(state IN ('registered','committed','no_effect','sealed_uncommitted')),
 effect_id TEXT CHECK(effect_id IS NULL OR length(effect_id) BETWEEN 1 AND 128),
 reason TEXT CHECK(reason IS NULL OR reason IN ('identical','conflict','closed','stale','denied','cancelled')),
 committed_s INTEGER CHECK(committed_s IS NULL OR (typeof(committed_s)='integer' AND committed_s BETWEEN 0 AND 9007199254740991)),
 committed_p INTEGER CHECK(committed_p IS NULL OR (typeof(committed_p)='integer' AND committed_p BETWEEN 0 AND 9007199254740991)),
 PRIMARY KEY(room_uuid,sequence), UNIQUE(room_uuid,mutation_id),
 CHECK((state='registered' OR state='sealed_uncommitted') AND effect_id IS NULL AND reason IS NULL AND committed_s IS NULL AND committed_p IS NULL
 OR state='committed' AND effect_id IS NOT NULL AND reason IS NULL AND committed_s IS NOT NULL AND committed_p IS NOT NULL
 OR state='no_effect' AND effect_id IS NULL AND reason IS NOT NULL AND committed_s IS NOT NULL AND committed_p IS NOT NULL)
);
CREATE TABLE canonical_tx_step (
 room_uuid TEXT NOT NULL, sequence INTEGER NOT NULL,
 step_id INTEGER NOT NULL CHECK(typeof(step_id)='integer' AND step_id>=0),
 value INTEGER NOT NULL CHECK(typeof(value)='integer' AND value>=0),
 ok INTEGER NOT NULL CHECK(typeof(ok)='integer' AND ok=1),
 PRIMARY KEY(room_uuid,sequence,step_id)
);
CREATE UNIQUE INDEX canonical_one_scope ON canonical_tx_step(room_uuid) WHERE step_id=0;
CREATE VIEW canonical_protected_uuid AS SELECT id AS room_uuid FROM rooms WHERE write_protocol=1 UNION SELECT room_uuid FROM canonical_room_control;
CREATE VIEW canonical_game_scope AS SELECT x.room_uuid,x.sequence FROM canonical_tx_step x JOIN canonical_room_control c ON c.room_uuid=x.room_uuid JOIN canonical_write_permit p ON p.room_uuid=x.room_uuid AND p.sequence=x.sequence JOIN rooms r ON r.id=x.room_uuid WHERE x.step_id=0 AND x.value=1 AND x.ok=1 AND c.protocol=1 AND c.lifecycle='active' AND c.scheduler_initialized=1 AND r.write_protocol=1 AND p.state='registered' AND x.sequence>c.sealed_through AND x.sequence<=c.reserved_high;
CREATE VIEW canonical_bootstrap_scope AS SELECT x.room_uuid FROM canonical_tx_step x JOIN canonical_room_control c ON c.room_uuid=x.room_uuid WHERE x.step_id=0 AND x.sequence=0 AND x.value=2 AND x.ok=1 AND c.protocol=1 AND c.lifecycle='bootstrap' AND c.reserved_high=0 AND c.sealed_through=0 AND c.acked_through=0 AND c.scheduler_initialized=0;
CREATE VIEW canonical_heartbeat_scope AS SELECT x.room_uuid FROM canonical_tx_step x JOIN canonical_room_control c ON c.room_uuid=x.room_uuid JOIN rooms r ON r.id=x.room_uuid WHERE x.step_id=0 AND x.sequence=0 AND x.value=3 AND x.ok=1 AND c.protocol=1 AND c.lifecycle='active' AND r.write_protocol=1;
CREATE TRIGGER canonical_rooms_insert_guard BEFORE INSERT ON rooms
WHEN (NEW.write_protocol=1 OR EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.id) OR EXISTS(SELECT 1 FROM rooms r WHERE (r.id=NEW.id OR r.code=NEW.code) AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=r.id))) AND NOT (NEW.write_protocol=1 AND EXISTS(SELECT 1 FROM canonical_bootstrap_scope WHERE room_uuid=NEW.id) AND NOT EXISTS(SELECT 1 FROM rooms r WHERE (r.id=NEW.id OR r.code=NEW.code)))
BEGIN SELECT RAISE(ABORT,'canonical_rooms_insert_blocked'); END;
CREATE TRIGGER canonical_rooms_update_guard BEFORE UPDATE ON rooms
WHEN EXISTS(SELECT 1 FROM rooms r WHERE (r.id=NEW.id OR r.code=NEW.code) AND r.id<>OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=r.id)) OR ((OLD.write_protocol=1 OR NEW.write_protocol=1 OR EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.id) OR EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.id)) AND (OLD.id IS NOT NEW.id OR OLD.code IS NOT NEW.code OR OLD.write_protocol IS NOT NEW.write_protocol OR NOT EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.id)))
BEGIN SELECT RAISE(ABORT,'canonical_rooms_update_blocked'); END;
CREATE TRIGGER canonical_rooms_delete_guard BEFORE DELETE ON rooms
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.id)
BEGIN SELECT RAISE(ABORT,'canonical_rooms_delete_blocked'); END;
CREATE TRIGGER canonical_players_insert_guard BEFORE INSERT ON players
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE (p.id=NEW.id OR (p.room_id=NEW.room_id AND (p.seat=NEW.seat OR (NEW.controller_request_id IS NOT NULL AND p.controller_request_id=NEW.controller_request_id)))) AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id)) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=NEW.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=NEW.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)))) AND NOT (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) AND (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=NEW.room_id) OR (EXISTS(SELECT 1 FROM canonical_bootstrap_scope WHERE room_uuid=NEW.room_id) AND NEW.seat=0 AND EXISTS(SELECT 1 FROM rooms r WHERE r.id=NEW.room_id AND r.write_protocol=1 AND r.status='lobby' AND r.host_player_id=NEW.id))) AND NOT EXISTS(SELECT 1 FROM players p WHERE (p.id=NEW.id OR (p.room_id=NEW.room_id AND (p.seat=NEW.seat OR (NEW.controller_request_id IS NOT NULL AND p.controller_request_id=NEW.controller_request_id))))) AND NOT (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=NEW.id) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=NEW.id)))
BEGIN SELECT RAISE(ABORT,'canonical_players_insert_blocked'); END;
CREATE TRIGGER canonical_players_update_guard BEFORE UPDATE ON players
WHEN EXISTS(SELECT 1 FROM players p WHERE (p.id=NEW.id OR (p.room_id=NEW.room_id AND (p.seat=NEW.seat OR (NEW.controller_request_id IS NOT NULL AND p.controller_request_id=NEW.controller_request_id)))) AND p.id<>OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id)) OR ((EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id))) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=NEW.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=NEW.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)))) AND (OLD.id IS NOT NEW.id OR OLD.room_id IS NOT NEW.room_id OR NOT EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE (p.id=NEW.id OR (p.room_id=NEW.room_id AND (p.seat=NEW.seat OR (NEW.controller_request_id IS NOT NULL AND p.controller_request_id=NEW.controller_request_id)))) AND p.id<>OLD.id) OR NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.room_id) OR (EXISTS(SELECT 1 FROM canonical_heartbeat_scope WHERE room_uuid=OLD.room_id) AND NEW.connected_at>=OLD.connected_at AND OLD.id IS NEW.id AND OLD.room_id IS NEW.room_id AND OLD.name IS NEW.name AND OLD.token_hash IS NEW.token_hash AND OLD.seat IS NEW.seat AND OLD.role IS NEW.role AND OLD.ready IS NEW.ready AND OLD.hero IS NEW.hero AND OLD.hp IS NEW.hp AND OLD.max_hp IS NEW.max_hp AND OLD.hero_options_json IS NEW.hero_options_json AND OLD.hand_json IS NEW.hand_json AND OLD.judgement_json IS NEW.judgement_json AND OLD.equipment_json IS NEW.equipment_json AND OLD.alive IS NEW.alive AND OLD.is_test_player IS NEW.is_test_player AND OLD.controller_type IS NEW.controller_type AND OLD.controller_request_id IS NEW.controller_request_id))))
BEGIN SELECT RAISE(ABORT,'canonical_players_update_blocked'); END;
CREATE TRIGGER canonical_players_delete_guard BEFORE DELETE ON players
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id)))) AND (NOT EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.room_id) OR (EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.player_id=OLD.id) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.player_id=OLD.id)))
BEGIN SELECT RAISE(ABORT,'canonical_players_delete_blocked'); END;
CREATE TRIGGER canonical_negation_window_submissions_insert_guard BEFORE INSERT ON negation_window_submissions
WHEN ((EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.window_id=NEW.window_id AND s.player_id=NEW.player_id AND (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=s.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))))) AND NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=NEW.room_id) AND EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND p.room_id=NEW.room_id) AND NOT EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.window_id=NEW.window_id AND s.player_id=NEW.player_id))
BEGIN SELECT RAISE(ABORT,'canonical_negation_window_submissions_insert_blocked'); END;
CREATE TRIGGER canonical_negation_window_submissions_update_guard BEFORE UPDATE ON negation_window_submissions
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR EXISTS(SELECT 1 FROM negation_window_submissions s WHERE s.window_id=NEW.window_id AND s.player_id=NEW.player_id AND NOT (s.window_id=OLD.window_id AND s.player_id=OLD.player_id) AND (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=s.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))))
BEGIN SELECT RAISE(ABORT,'canonical_negation_window_submissions_update_blocked'); END;
CREATE TRIGGER canonical_negation_window_submissions_delete_guard BEFORE DELETE ON negation_window_submissions
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) AND NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.room_id) AND EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND p.room_id=OLD.room_id))
BEGIN SELECT RAISE(ABORT,'canonical_negation_window_submissions_delete_blocked'); END;
CREATE TRIGGER canonical_shared_response_window_submissions_insert_guard BEFORE INSERT ON shared_response_window_submissions
WHEN ((EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id=NEW.room_id AND s.window_id=NEW.window_id AND s.player_id=NEW.player_id AND (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=s.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))))) AND NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=NEW.room_id) AND EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND p.room_id=NEW.room_id) AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id=NEW.room_id AND s.window_id=NEW.window_id AND s.player_id=NEW.player_id))
BEGIN SELECT RAISE(ABORT,'canonical_shared_response_window_submissions_insert_blocked'); END;
CREATE TRIGGER canonical_shared_response_window_submissions_update_guard BEFORE UPDATE ON shared_response_window_submissions
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) OR EXISTS(SELECT 1 FROM shared_response_window_submissions s WHERE s.room_id=NEW.room_id AND s.window_id=NEW.window_id AND s.player_id=NEW.player_id AND NOT (s.room_id=OLD.room_id AND s.window_id=OLD.window_id AND s.player_id=OLD.player_id) AND (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=s.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=s.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))))
BEGIN SELECT RAISE(ABORT,'canonical_shared_response_window_submissions_update_blocked'); END;
CREATE TRIGGER canonical_shared_response_window_submissions_delete_guard BEFORE DELETE ON shared_response_window_submissions
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id) OR EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=p.room_id))) AND NOT (EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.room_id) AND EXISTS(SELECT 1 FROM players p WHERE p.id=OLD.player_id AND p.room_id=OLD.room_id))
BEGIN SELECT RAISE(ABORT,'canonical_shared_response_window_submissions_delete_blocked'); END;
```

Guard requirements: all 12 I/U/D triggers on rooms, players, both submission tables; OLD/NEW scope and all unique collision victims, including legacy OR REPLACE, cannot mutate protected rows. Nested existing activity UPDATE remains GAME scope; private audit INSERT inside same transaction, no audit grant from a marker. Explicit child deletes before protected player delete; no protected implicit cascade. Heartbeat scope preserves all player fields except monotonically increasing connected_at. Verify both actual schema chains' PRAGMA table_info, indexes, FKs and triggers against literal guard fields. If any extra physical column, FK, unique key, view or recursive trigger path differs, STOP and Architect revises literal guard. Do not assume schema.ts equals storage. Protected write protocol0->1 conversion forbidden, only new protected create. Protected insert/replace raw attempts fail; stale writers may still read and return old formats, hence fleet/read activation gate remains independent. 0004 audit and 0007 activity rollback proof mandatory. SQL appendix from v0.8 is selected candidate, not tested. Scope scratch step0 uniqueness and cleanup inside batch; add receipt transition guard only if proof demonstrates need (typed executor remains sole writer). No direct control-table client access.

## 4. Exact transactional algorithms

Notation: every SQL statement is independently prepared, with static indexed binds; A(n,k) immediate changes() assertion, B(n,predicate) fixed predicate witness; positive n distinct in batch, q=0 for metadata. No assertion between a historical changes()-consumer and original DML; replace stop marker consumer with explicit stored step witness. Check semantics not just matched counts. Failure aborts whole D1 batch incl trigger effects. End batch deletes exactly own scratch; readback immutable receipt/control. Before any scratch insert, B checks NOT EXISTS canonical_tx_step for room using its own unique positive step; no persistent scratch tolerated. Implement B initial check as first INSERT SELECT VALUES with CASE over absence (before insert sees none); then later step0. Cleanup is fixed DELETE by room,sequence; verify zero scratch with trailing SELECT, no mutation after cleanup. No external call mid-batch.

```sql
-- A
INSERT INTO canonical_tx_step(room_uuid,sequence,step_id,value,ok)
 VALUES(:R,:q,:n,changes(),CASE WHEN changes()=:k THEN 1 ELSE 0 END);
-- B (predicate substituted by static operation template, never caller SQL)
INSERT INTO canonical_tx_step(room_uuid,sequence,step_id,value,ok)
 VALUES(:R,:q,:n,0,CASE WHEN (/* fixed predicate */) THEN 1 ELSE 0 END);
```

**Bootstrap W01.create:** current create always empty lobby (no autonomous obligation). Select first-release exception only for that exact operation, no autonomous bootstrap in initial activation. One D1 batch: B absence room UUID/code/control and scratch; INSERT control protocol1/bootstrap/S=P=0/latch0 A1; INSERT step0 sequence0 value2 ok1 A not needed (insert constraint); INSERT rooms(id,code,host_player_id,status,max_players,created_at,write_protocol) VALUES(R,code,host,'lobby',max,now,1) A1; INSERT players(id,room_id,name,token_hash,seat,connected_at) VALUES(host,R,name,hash,0,now) A1; B room/host exact and count=1, no active pending/turn; UPDATE control SET lifecycle='active',scheduling_revision=1,projection_revision=1 WHERE exact bootstrap+latch0+high0 A1; cleanup; SELECT exact room/control/host. Only return token after known atomic commit. Random room/code/host/token minted once; collision rollback. Lost ACK same in-process generated UUID + exact host/hash readback, no new UUID until result known; after process loss new HTTP create distinct command, no automatic replay. Any autonomous first admission deferred pending separate design/authorization. No room authorization from orphan control.

**First DO init and register:** fresh primary read exact active protected control, high=floor=ack=0/latch0 and valid actual lobby/bootstrap. Durable DO UUID record created once; no grant until intent+Alarm durable. First registration sets scheduler_initialized=1 in same transaction as high update; subsequent register requires latch1 (lost response read exact). If existing protected latch1 and DO state missing, fail closed even all floors zero. Latch0 may initialize only verified no previous register and no unknown playing state; never reset from floors. Re-read D1 and durable state before allocation. B initial scope/room/check floor; INSERT permit SELECT from control WHERE R/protocol1/lifecycle active/high=q-1/q>floor/q-ack<=32, matching protected room; A1. UPDATE control SET reserved_high=q,scheduler_initialized=1 with same old high/floor/cap and latch rule; A1. cleanup, SELECT exact tuple. Sequence 1..MAX, never reused. Replay lookup exact primary control+permit: same registered tuple => grant iff current durable nonrevoked intent; terminal=>receipt, q<=ack=>retired_unknown, mismatch=>blocked, unknown=>seal/recover. No INSERT OR IGNORE.

**GAME witness:** after B(no existing scratch), insert step0 value1/ok from EXISTS join control c, permit p, rooms r on R; c.protocol=1 active/latch1, r.write_protocol=1, p.q/m/d/k exact registered above floor and <=high, c.S=expectedS, r.status=oldStatus/phase IS oldPhase/epoch=oldEpoch/pending IS oldPending, fixed current principal + actual domain predicate; reject if S or P max. Required DML with A per R/P/H/N count; old values exact IS for null-safe byte fences. Assert final physical partition and next checkpoint/owner, then:

```sql
UPDATE canonical_room_control
 SET scheduling_revision=scheduling_revision+1, projection_revision=projection_revision+1
 WHERE room_uuid=:R AND protocol=1 AND lifecycle='active'
 AND scheduling_revision=:expectedS AND :q>sealed_through
 AND scheduling_revision<9007199254740991 AND projection_revision<9007199254740991;
-- A(90,1)
UPDATE canonical_write_permit SET state='committed',effect_id=:effectId,
 committed_s=(SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=:R),
 committed_p=(SELECT projection_revision FROM canonical_room_control WHERE room_uuid=:R)
 WHERE room_uuid=:R AND sequence=:q AND mutation_id=:m AND intent_digest=:d
 AND operation_kind=:k AND state='registered';
-- A(91,1), cleanup, SELECT exact receipt
```

No domain writes after receipt state change. Failed CAS or required zero rolls back all scratch/domain/receipt/S/P, registered remains; internal seal/cancel, not fabricated no_effect from SQL error. Verified no_effect (identical/conflict/closed or explicitly cancelled) uses no GAME scope, B exact registered tuple/current authorized semantic condition and same snapshot, UPDATE exact tuple registered above floor SET state='no_effect',reason,committed_s/p=current; A1, cleanup, read. Denied user response existing 403/404, no private receipt disclosure. Internal cancellation is not authorized game response. Lost batch response read exact immutable receipt; if still registered and not sure, revoke/seal first, fresh authoritative read, no blind repeat. For concurrent independent W07 only allow one bounded fresh replan after definitive previous closure, same immutable choice, current auth/window/deadline/ActionRevision, new sequence+mutation ID (parent attempt only in request memory). No replan physical actions or random choices automatically.

**W19.setReady (proof):** exact member sorted first controlled seat, lobby, oldReady and requested bool. GAME scope; UPDATE players SET ready=:ready WHERE room_id=:R AND id=:actor AND token_hash=:hash AND ready IS :oldReady AND ready IS NOT :ready AND EXISTS(SELECT 1 FROM rooms WHERE id=:R AND status='lobby' AND write_protocol=1); A1. Identical path B same current authorized ready, no_effect; no activity touch. Race start/credential revocation aborts. No grant based on pre-read.

**W02.enableAllBot (proof):** actual flags testModeEnabled and botDemoEnabled, exact sole seated host, token, human/non-test/seat>=0 and lobby non-test. GAME witness also exact host/old ready/alive/controller fields and roster. R1 UPDATE rooms SET test_room=1,test_hand_preset_json=:randomPreset,test_hand_config_revision=0 WHERE id=R AND host_player_id=host AND status='lobby' AND test_room=0 AND (SELECT COUNT(*) FROM players WHERE room_id=R AND seat>=0)=1; A1. P1 UPDATE players SET seat=-1,ready=1,alive=0,is_test_player=1,controller_type='test' WHERE id=host AND room_id=R AND token_hash=hash AND seat=oldSeat AND ready IS oldReady AND alive IS oldAlive AND controller_type='human' AND is_test_player=0 AND EXISTS(SELECT 1 FROM rooms WHERE id=R AND host_player_id=host AND test_room=1 AND status='lobby'); A1. B controller and roster exact. Both effects same batch; no fake Work. Forced P0 after R1 must restore room flags and permit registered, revisions unchanged.

**W07.SHARED / NEGATION (proof):** exact current legal validated immutable choice; existing route eligibility, controller and actor/card/faction/seatOrder/current window/settlement guard plus S. Preserve Shared parsed-valid lock vs Negation row presence; malformed current row blocked, no overwrite. Table enum only. Plain INSERT INTO selected fixed table(room_id,window_id,player_id,submission_json,created_at) SELECT R,window,actor,normalized,now WHERE EXISTS(SELECT 1 FROM rooms WHERE id=R AND write_protocol=1 AND phase IN (fixed shared response/dying or Negation response) AND pending_json=oldPending AND json_extract(pending_json,'$.kind')=fixedKind AND json_extract(pending_json,'$.windowId')=window AND json_extract(pending_json,'$.deadline')>now) AND NOT EXISTS(SELECT 1 FROM fixed table WHERE exact PK); shared PK R/window/actor; Negation window/actor independent of room. In same batch ensure actual expectedPending parsed as open not settlement (fixed typed planner and exact CAS); no other current owner. Immediately INSERT step10 changes(), ok if 0/1. On 0 B verifies same-room exact own row bytes from coherent pre-read + normalized parse equality/conflict, or verified closed with no accepted row, never accept cross-room collision or malformed. If row changed since pre-read (including unexpected new row), fail and seal; bounded fresh replan as above. For 1 revision UPDATE as normal with additional step10.value=1; A90 expected step10.value (0/1). Receipt UPDATE exact registered tuple state CASE step10=1 committed else no_effect, effect_id only on 1, reason only on 0, s/p current; A91=1. No card payment/settlement here. At deadline equality no new insert, early settlement remains separate W08. No raw other intent in read/receipt. Current local proof must exercise both tables, actual PK differences and two simultaneous eligible seats.

**W01.join after proof:** SELECT-based insert current R/code/protocol1/lobby/non-test, capacity MIN(max_players, existing configured limit), seat free/range, distinct generated ID/hash; A1. Exact old roster S and no cross-HTTP retry. Host/seat uniqueness uses actual indexes. R0 except activity trigger where proven; no grant until committed receipt and current snapshot. W16 heartbeat separate step0 seq0 value3 scope, current credential + session selection, skip pure generated-seat room like original; UPDATE only connected_at where room_id=R/hash=currentHash/connected_at<now-60000; A expected count from coherent current snapshot rechecked under same batch B, bounded 0..N; zero S/P; exact all-column guard. No heartbeat exemption to generic raw UPDATE.

## 5. Permit/Seal/ACK state machine — existing DO

D1 register/commit/seal serializes truth; DO orchestrates intent durability, never an alternate canonical writer. Existing BotProgressAlarm per rooms.id (verify actual idFromName identity; no new DO class). New private state key canonical-f1-v1: UUID, version, generation, allocatedHigh, coveredThrough, confirmedAckThrough, coveredS, map at most 32 entries {q,m,d,k,expiresAt,status:allocated|registered|revoked|terminal}, latest descriptor and wake reason/due, failure count. All counters safe; map exactly contiguous confirmedAck+1..allocatedHigh, no duplicate q/m, no secret/private choice. Missing map/latch mismatch -> blocked; D1 ack must not exceed coveredThrough; D1 high<=allocatedHigh; floor<=high; if D1 high>allocatedHigh or tuple missing below high, corruption (not repair). Private methods allocate/register/observe/revoke/seal/cover/confirmAck; generation fencing on every transition, not public RPC. Existing mutationTail serializes local orchestration; do not hold DO transaction across D1/Queue I/O. Revalidate generation+tuple+floors after every await. Use SQLite-backed DO storage transaction for state plus single Alarm, await durability/output gate before external grant. Cloudflare [DO storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/) and [alarms](https://developers.cloudflare.com/durable-objects/api/alarms/) are API references, not local proof. If actual transaction/alarm atomic behavior fails, STOP; do not publish grant from memory. One alarm at min(existing legal due, unresolved permit watchdog, recovery retry). Never clear earlier/newer wake when updating one intent. Alarm entry re-arms durable recovery before external D1/Queue work; duplicate alarm harmless. Candidate watchdog lease 15s for local proof (not gameplay timeout or approved deployment); bounded retry +1/2/5s, then durable blocked failure/alert, no healthy idle. Exact expiry only revokes local permission and requests seal, not proof of D1 outcome. DO storage missing after first latch => fail closed. No interval poll or new service.

<allocation> primary verify active control and map; cap allocatedHigh-confirmedAck<=32; persist new q, immutable tuple, deadline+alarm atomically; register exact q contiguous; on lost register response primary lookup then grant only if exact registered and local intent still current/not revoked, otherwise seal. Crash before register: known allocated tuple becomes sealed tombstone. No grant before prearm. No gap allocation after ambiguous previous registration unless complete durable map can seal missing prefix; no reuse. Registration and seal race on D1 floor; late registration rejected.

<seal> take contiguous old F+1..T from known durable map, each terminal or explicitly revoked; can seal revoked live grants (D1 order decides). Candidate max32 tuple bound, no unknown gaps, no reliance on wall time. Use metadata q=0 B control old F, target within allocated cap, matching UUID/protocol, latch1 for any existing registration; first-allocation revoke before register may set latch1 while recording first tombstone, in same batch as high update. For each known q: INSERT permit SELECT exact tuple,state='sealed_uncommitted' FROM control WHERE oldF/high=q-1/cap and NOT EXISTS q; B exact row tuple and valid state (missing q<=high corruption); UPDATE control SET reserved_high=MAX(reserved_high,q),scheduler_initialized=1 WHERE oldF/high>=q-1/cap; A1; UPDATE permit SET state='sealed_uncommitted' WHERE exact tuple registered; B exact terminal tuple. Final B count=T-F and all terminal; UPDATE control sealed_through=T WHERE old F/high>=T/cap; A1; read ordered receipts/control, cleanup. Commit before seal preserved; seal before commit rejects. Retried seal floor>=T read retained details/ack (retired_unknown not effect proof); partial overlap rebuild remaining exact range after primary read. Floor does not free capacity or advance S/P. Proof 32 prefix maximum statement count and per-statement <=100 binds/100KB; [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) apply; do not assume local proof of production capacity.

<cover> coherent primary batch room+players+both current submission sets+control; classify current canonical obligation from same S. Ensure each terminal receipt's committed_s<=observed S and exact tuple. Re-read current DO generation, map; persist coveredThrough contiguous prefix, coveredS, exact consumed receipt identity, descriptor, next real Alarm/issued transport or verified human wait/terminal; if newer intent exists retain its watchdog and cannot declare healthy idle. Queue ACK requires durable proof tied to delivery ordinal/ticket+generation; stale or deferred delivery only ACK if current durable owner/wake demonstrably covers it. Preserve D100 final-grace and receipt ordinal. A new external write requires prior durable prearm, so later S cannot become silently uncovered by older closure. Stable idle only no unresolved map/gaps, current canonical S covered, exact no legal server/bot obligation, no active Work/lease requiring recovery. No boolean handled/expired/terminal-like phase proof. Blocked/corrupt => typed critical failure, not idle. If no alarm can be written, no ACK/grant; report failure and existing retry mechanism. One alarm, no periodic sweeping.

<ack> private current DO proof only; D1 cannot independently read DO durable storage. B exact old ack a and a<A<=sealed, coveredS<=current S, count terminal permit rows in (a,A] = A-a, no committed_s>coveredS. UPDATE control SET acked_through=A WHERE exact a and A<=sealed A1; DELETE permit WHERE R and a<q<=A and terminal state A(A-a); cleanup, readback. DO only drops map entries and advances confirmedAck after primary D1 ack proof and <=coveredThrough; lost ACK read watermark; never reuse q or reinterpret retired effect. D1/DO cap 32 independent, seal alone no capacity. No TTL-only deletion; retain control forever for initial protected room lifetime (no protected deletion), storage policy and UUID exclusion must be separately approved before room retirement or real activation. Queue ACK may follow durable cover before D1 confirmation only if retained alarm guarantees ACK retry; selected initial simpler rule: confirm D1 ack and durable next coverage before ACK, otherwise Queue retry with existing limits. Do not claim indefinite liveness under outage.

## 6. Read Control interface — AI to UX3

In app/api/rooms/read-snapshot.ts extend existing batch with control LEFT JOIN scoped via current rooms.id/code/expectedUUID, same snapshot; do not expose control raw. Keep legacy loadRoomReadSnapshot shape and behavior until WP2 release. Internal read-only helper readControlSnapshot({code,expectedRoomId,credentialHash,requestedViewerId,mode,schemaVariant,configVariant}) returns discriminated:
- missing/denied/unsupported/invalid_control (no room private data, no fallback protected);
- legacy (explicit protocol0, no control; no P; existing uncached route/recovery);
- protected {roomUuid,protocol:1,projectionRevision,effectiveViewerId,currentGrant:{kind:member|test_controller,hostId,controlledSeatIds sorted,viewerId,visibilityClass},mode,eligible:boolean} plus request-local snapshot (not part of cache key/public output). Current grant derived from actual token hash match and existing resolveRoomStateViewer behavior in same batch; reject empty/revoked; auto/ambiguous/controller-only/diagnostics/recovery excluded optimization; explicit current eligible viewer only; no credential hash/token, S, permit, lease, raw hidden roles/hands or submission content in read-control metadata. No normal DO call. Same batch SQL SELECT r.id,r.write_protocol,c.protocol,c.lifecycle,c.projection_revision, EXISTS scratch marker AS invalid_scope FROM rooms r LEFT JOIN canonical_room_control c ON c.room_uuid=r.id WHERE r.code=? AND (? IS NULL OR r.id=?); validate protocol/control agreement and safe integer, protected active, no orphan scratch; for legacy schema-not-yet-installed use explicitly versioned legacy-only binary/config, never infer from arbitrary SQL error. Wrong UUID not old room. Use existing full batch's own window query and viewer selection; no other seat private payload in read metadata/cache. D1 snapshot linearization not guarantee against future revocation.

For lightweight metadata and full miss separately, recompute grant+effective viewer+UUID/protocol/P in each coherent batch, exact equality + mode/schema/config; one retry then 503 if still mismatched; no stale cached result, no 304. Recompute presence, runtime latest status and authorized timed overlay per request (PD12–16); UX3 owns L1/ETag/Clock/Gateway and exact wire semantics. No S/P-derived public ETag, no cache key based on actionRevision, no auto controller fallback for optimization. Wrong credential/host loss no current grant, deny; legacy compatibility unchanged. Current main loadRoomReadSnapshot SQL is actual three-statement seam; not a second persistent projection model. GPP/UX3 Architect to review this interface delta only.

## 7. Continuation/closure — one server owner

Descriptor = UUID/protocol/S/epoch/phase/checkpoint/window/effectId and {kind:terminal|human_wait|bot_action|server_immediate|server_due|blocked; owner; dueAt only actual legal due; reason}; no raw plan in queue. Pure classifier from coherent canonical state and submission sets, not botControllerSnapshot eligibility gate or bot-obligation structural parser alone. Precedence: true terminal status+proof, invalid/unsupported block, legal existing server due/immediate (if window permits early settlement only according to existing policy), genuine bot decision, authentic current human/Test choice, else blocked. Human displayed deadline/Harvest chooser deadline not new server auto-pass. No fake human choices or new timeouts. Existing legal shared/Negation/Harvest settlement/dying expiry/discard handoff/defeat/post-Judgement turn checkpoint transferred exactly, normal draw/hero choice only if already server authority (final initialization when all selected). Server principal no Bot Work/budget; existing genuine Bot Work/lease behavior preserved. Run one exact stage via writer, persist next owner in existing canonical pending/checkpoint/phase/epoch atomically; use receipt to reclassify and seal/cover before acknowledging. Pure Human, Mixed, ordinary Test, All-Bot same classifier; preserve legacy GET/advance_timers until per-path no-client proof and WP5 acceptance. Terminal bool finishIfWon/advanceDefeat handled not authoritative: committed/already_terminal/stale_playing/invalid_current. Stop-winning exact R1+audit1 and eligible Work/lease proof; already-terminal R0/audit0, no synthetic marker. Work W1+L1 atomic required/compensated proof, runtime bookkeeping never proves canonical cost. Stale generation/epoch/UUID cannot clear successor. No cleanup on timer expiry or invented pass.

## 8. Ordered future writer conversion groups (not released)

Use existing source audit branch records and GPP matrix, no fresh inventory. Required count notation R room, P player, H shared, N Negation, A audit, W Work, L lease. Each operation-specific builder MUST freeze current old byte fields and expected actual affected ID set (not postcommit meta counts), validate semantic delta and physical card identity multiset across deck/discard/hand/equip/judgement/held pending; same player merged; old checkpoint/interaction/phase/epoch and action authority. New operation proof is exact next stage persisted, not HTTP success. Source anchors above. **Only §4 proof operations are code-ready mechanism contracts; the following groups are dependency boundaries and mandatory design requirements, NOT a complete per-subtype registry.** Architect must expand remaining exact branch SQL/row counts/test contracts before Manager release, not delegate architecture research to Agent.

| Future ID / dependency | Required group / bounded acceptance |
|---|---|
| FND-PORT-01 after FND-BASE-01 | W01/02/19/W16 create/join/add-remove bot/test seats/preset/ready/heartbeat. R/P counts as existing registry part1; W02 remove explicit H/N exact owned rows before P1; addTestSeats PN distinct, N0 no effect; current host/seat/controller/token fences; rate reservation W16 existing attempt policy, ambiguous reservation blocks retry. Concurrent capacity, wrong grant, duplicate requestId and lost ACK. Exact remaining W02 SQL pending Architect. |
| FND-PORT-02 after 01 | W03 hero start Rclaim1+PN assignments+Rfinal1; initial deal Rclaim1+PN hands/HP+Rfinal1; choose P1 exact options and current selector, no twice dealing; W04/05 draw/play/skill cost R1+exact P set, same physical destination or held checkpoint. N seat failure rollback, RNG frozen. |
| FND-PORT-03 after 02 | W06/07/08/09/10/11 response/submission/settlement/distribution/judgement/damage; W07 0/1 separate; W08 coherent active window submissions and S+claim/lease; exact winner/priority, paid physical card + R/P/retired H/N set; losing claim leaves submissions. W09 held pool partition; W10 D101 effective checkpoint preserves chosen intent, current stage and physical destination. W11 actual damage/HP and nested rescue owner. F01–07 targeted legal fixtures only. |
| FND-PORT-04 after 03 | W12 defeat R1+target P1+source P0/1 for exact reward/penalty, conserved zones and checkpoint, recursive group/rescue/turn; W13 turn boundary R1+P1 when discard/payment, exact handoff epoch/due/next seat; W14/15 expiry/stop closure R1/A1 vs already terminal R0/A0. W17 W1+L1 atomic budget claim. |
| FND-PORT-05 after 04 | W16–21 all operational/trigger/cascade/capability paths and pass-through GET/internal POST/DO/Queue/timers; no dormant maintenance; exact reachability of every existing Wxx operation plus PR13 delta, negative no-capability tests. No unclassified bypass. |
| FND-CONT-01 after covered paths in 03/04/05 | Integrate typed descriptors and private server ticket into current DO+Queue, no Bot gating for non-bot server continuation. Four-mode local seeded fixtures, no client polling for accepted legal paths, no fake decisions, nested/late ACK/restart. WP5 remains per-path GPP/UX coordination. |
| FND-READ-01 after BASE and relevant port coverage | AI internal same-snapshot read interface only, no UX HTTP/cache mounting or activation; current viewer/grant/UUID/legacy negatives; UX3 Architect compatibility decision. |

F01 Borrowed Sword payment/response stage; F02 Lust/Daredevil/Retaliation split; F03 Cultivation actual earned draw destination; F04 Legacy <2 keep physical original supply; F05 played Harvest root paid/moved even zero chooser/card; F06 stale shared marker scope; F07 Yin Yang persist hand+deck+discard on reshuffle. These are existing reviewed hazards/conditional rule dispositions, not new confirmed incidents. Reproduce legal targeted fixture and conservation, escalate rule conflicts; no blanket hero change, B5 remains separate. Use existing tests/api/{borrowed-sword,shared-response-window,judgement,huang-yueying,group-root-public-card-proof,concurrency,bot-runtime-integration,four-bot-test-mode}.test.mjs as regression anchors; exact additional subtypes/fixtures chosen by Architect at each port design gate. No complete WRITER_COMPLETE claim until actual per-subtype registry + reachability + real proof.

## 9. Formal migration, activation and rollback

Sole formal production journal idx15 tag0015_production_bot_runtime (16 entries); proposed next formal production idx16 0016_canonical_write_protocol only after actual re-anchor and authority. Historical DEV journal idx17 tag0017_confused_marvel_boy (18 metadata entries) plus tracked SQL-only 0018_bot_room_scheduler_budget.sql (19 actual SQL), replayed once as local compatibility specimen under binding §17. No new DEV migration or DEV metadata append. Logical equivalent DDL §3 plus Drizzle schema.ts models/metadata snapshots; don't copy/rename historical divergent 0013, don't regenerate older migrations, preserve journal order and append-only SQL. Statement breakpoints only between complete SQL statements, never trigger internal semicolon. Proof first: temporary local SQL applied separately to two isolated baseline stores, compare PRAGMA columns/indexes/FKs/triggers/constraints and actual behavior. Formal migration artifact work separate Owner authority after proof. Production deploy workflow uses formal production ledger, so do not push migration files to auto-deploy branch without explicit GPP/Owner integration plan; exact CI policy and no manual workaround. No remote migration implied by local tests.

Activation stages: (1) accepted local proof; (2) approved additive formal migration artifact and protocol-aware code with admission disabled, verify old legacy behavior; remote schema execution separately authorized and coordinated with R7/CI; (3) all transitive protected writers, old/in-flight writer trigger fence, read control and server continuation evidence accepted on Main; (4) GPP/Owner explicit protected new admission only, existing rooms remain legacy; no autonomous bootstrap, no protected physical delete. Inventory of actual active Worker/DO/Queue revisions and in-flight requests plus guard negative tests, old code can fail but cannot corrupt; old DO software may still be running across deployments, verify actual version transition/drain (no guessed waiting period); never route optimized read to old unsupported code. Admission flag default false, enabling not part of proof. No production activation until resource/retention/storage policy, rollback binary, and UX compatibility approved. No Stage/Production hosted smoke or cleanup under this authority. Rollback disable new protected admission only; keep schema/guards/control/receipts and last protocol-aware binary serving protected rooms; never 1->0, drop, reset, old incompatible binary or automatic legacy fallback. If can't safely serve, deny/503 and escalate, no gameplay downgrade. Formal local migration proof separately from actual deployment/activation evidence.

## 10. FND-PROOF-01 original candidate — archived

Closed local mechanism task. [Original candidate §§10–11](https://github.com/dmoneyUK/three-kingdoms/blob/4246133fb20d35e906fa8438cee8ba1c0ae036e6/docs/AI_PLAYER_F1_FOUNDATION_CONTRACT.md#10-fnd-proof-01-exact-first-executable-candidate-task-hold); final approved scope §§13–16.2 + §17 and F1.13–F1.16 corrections. Earlier proposal does not supersede later amendments.

## 11. Dependency authority — current

See [F1.12 master backlog](AI_PLAYER_DESIGN.md#f112--current-rolling-architecture-design-backlog-architect-2026-12-11-design-only), [exact Owner phase grant](https://github.com/dmoneyUK/three-kingdoms/blob/e5aeb1cd900640bc602292ce46ae1d749f4e324b/docs/AI_PLAYER_DESIGN.md#manager-phase-authorization--earliest-ux3-wp2-a-capability-handoff-2026-12-13), Manager Roadmap and GPP §14. Local/shared proof gate satisfied; named accepted Main dependencies, separate applicable authority and production tests remain. No blanket release or activation.

## 12. F1.9.1 — actual BotProgressAlarm single-alarm integration correction (supersedes any conflicting §5/§10 wording)

Main worker/bot-progress-do.ts blob 44e0afa2, StorageLike L43+, serialized L836, persist L977–982, alarm L2158–2193 and worker/bot-progress.ts L223/233/266 prove existing roomId->DO identity, single alarm, serialized mutationTail and coalesced storage writes. StorageLike does not expose a transaction method. Do not introduce a second scheduler or independently arm/delete a permit alarm. Select existing SQLite DO no-intervening-await coalescence mechanism, subject to real runtime durability/failure proof. Existing mutation execution bound 10,000 ms replaces the §5 illustrative 15s watchdog; no change to D100 final claim grace, existing retry policy or production constants by this document.

Protected-only shared persist seam, called inside existing serialized ownership boundary: compute next v2 state + F1 record, and next alarm as min of current legal nextAlarmAt(v2), every unresolved permit deadline, seal/recovery retry, pending D1 ACK reconciliation and any required continuation wake. Construct all storage.put calls and one setAlarm/deleteAlarm call synchronously before awaiting Promise.all; only after successful durable completion can an external grant/queue ACK be issued. Do not call existing persist separately with an independent alarm. Preserve legacy path byte-equivalent in behavior. On protected path, deleteAlarm is legal only if durable map has no unresolved entry, D1 ACK is confirmed through required floor, coveredS current and canonical wait/terminal proof allows no next wake. An unknown outcome is not idle. Never write fictitious terminal state to remove an alarm.

Alarm entry must inspect F1 state/identity before existing terminal/empty-v2/legacy-cleanup deleteAlarm branches. For protected state select due work under the same serializer; persist recovery watchdog and state first, release serializer before any external D1/Queue call, reconcile result by identity/generation/S on re-entry; stale callbacks must not clear current state. Do not recursively acquire mutationTail. No durable grant on failed put/alarm completion; fresh read/reconciliation is mandatory. Lost durable response is handled as unknown, not as absence. All old alarm clear and terminal branches must be covered before protected enablement.

FND-PROOF-01 may, only when separately authorized, use the real existing BotProgressAlarm class via a minimal private test-capability seam in worker/bot-progress-do.ts, existing isolated local runtime and proof fixture. No public HTTP capability, no new deployed class, no production config or legacy behavior change. Prove actual coalesced put + Alarm durability across restart, failure injection and lost response; verify earlier existing v2 due wins, earlier F1 due wins, stale callback cannot cancel newer wake, no-v2 and terminal branches preserve F1 outstanding alarm, and both confirmed closure and legacy terminal cleanup still clear when legal. Real Queue ACK after durable coverage and alarm, not a fake ACK callback alone. If the runtime cannot establish coalesced durability or actual class/Queue seam without expanding production scope, STOP, Architect revises contract; do not silently use in-memory fake or independently armed alarm. This is a mechanism proof boundary, not authorization for production continuation conversion.

## 13. F1.10 — binding ADR-007 §10 correction (2026-12-11; DESIGN COMPLETE FOR LOCAL PROOF / MATERIAL HOLD)

**Current authority:** [Main ADR-007 §10](https://github.com/dmoneyUK/three-kingdoms/blob/950c64ae0033b773d010d4b72cb22f78e7983976/docs/GPP_READ_WRITE_ARCHITECTURE.md#10-f1-shared-foundation--gpp-independent-disposition-2026-12-11-current) F1_SHARED_DIRECTION_ACCEPTED / CHANGES_REQUESTED / MATERIAL_HOLD. [UX3 D22.80](https://github.com/dmoneyUK/three-kingdoms/blob/dcdea32018ec852841856905935de2e60032f51f/docs/UX3_DESIGN.md) is the actual compatible read delta. F1.10 resolves those contract changes for the narrow FND-PROOF-01 mechanism. Sections 13–16 override conflicting statements in §§2–12 (especially initial register latch, rollback/no_effect, first watchdog, read helper and proof scope). Same three tables, same writer and room DO, not a second design. The SQL in §3 is the selected candidate plus the exact modifications in §13.1. All later ports still require detailed per-operation implementation contracts; no WRITER_COMPLETE claim.

Observed Main 950c64ae0033b773d010d4b72cb22f78e7983976, AI 45abb28c34e1c99d8c36e40f0453c7f8431ff72a, UX dcdea32018ec852841856905935de2e60032f51f. Main ecd92ce5→950c64ae diff five GPP Markdown files only; previous accepted route/read/DO/schema anchors unchanged. GPP independently records A1 PR16 Main run48834141674 all four jobs success, deploy NOOP/health PASS, Worker c88dd6a4-5fa9-4399-b06b-1b06f3d20442 at 17:25 UTC (deployment-time evidence, not current live check). D100/D101/A1 closed; no duplicate inventory or task. UX U1/U2 closed. GPP §10.3 explicitly says no extra routine GPP approval of conforming Architect design; actual local evidence then GPP shared proof review before inactive rollout. Owner has authorized design only, not local code execution. Do not dispatch or push material to an automatic deployment path.

### 13.1 Exact DDL delta, identity and permanent fence

Use §3 literal DDL/12 canonical triggers in one temporary local candidate, with these substitutions BEFORE executing the candidate (not a subsequent ALTER of the newly created tables). This is the single selected DDL. Add to canonical_room_control:
```sql
CHECK(lifecycle='bootstrap' OR (scheduling_revision>=1 AND projection_revision>=1)),
CHECK(scheduler_initialized=1 OR (reserved_high=0 AND sealed_through=0 AND acked_through=0)),
CHECK(lifecycle<>'retired' OR (reserved_high=sealed_through AND sealed_through=acked_through))
```
Replace the original mutation_id length-only CHECK in canonical_write_permit with:
```sql
mutation_id TEXT NOT NULL CHECK(
 length(mutation_id)=length(CAST(sequence AS TEXT))+33
 AND substr(mutation_id,1,length(CAST(sequence AS TEXT))+1)=CAST(sequence AS TEXT)||':'
 AND substr(mutation_id,length(CAST(sequence AS TEXT))+2) NOT GLOB '*[^0-9a-f]*')
```
Replace scratch sequence, step_id, value declarations with integer CHECKs between 0 and 9007199254740991; append:
```sql
CHECK(step_id<>0 OR (value=1 AND sequence>=1) OR (value IN(2,3,4) AND sequence=0))
```
Scope 1=GAME, 2=bootstrap, 3=heartbeat, 4=operational (noncanonical only; §14.2). CHECK ok=1, unique room step0, permit unique(room_uuid,mutation_id), exact state-specific receipt shape retained. No foreign-key cascade from permit/control or scratch to rooms. Keep explicit room protocol; only new protected creation, UUID never reused. No public arbitrary SQL or raw receipt/control edit. Control and permit metadata written exclusively by fixed batch builders, not client or old Worker. Schema guard defense against accidental bypass, not compromised DB credentials.

Internal attempt identity = (room UUID, q, mutationId, digest, operationKind). mutationId is generated once by DO as decimal canonical q + ':' + 32 lowercase hex UUID nonce without dashes; no leading zeros, validated in TS and above DDL. Intent digest binds q and mutationId, normalized plan/fence, operation and principal nonsecret identity; compute via existing §2 length-prefixed domain encoding, use private request-local plan only. DO preallocates q under serializer, supplies q/mutationId to fixed digest function via the internal request (or computes digest from request-local plan inside DO before persisting; select the latter for proof: DO receives fixed proof operation, validated immutable plan and fence, computes digest, persists only tuple). No grant until durable prearm/register. The plan is NOT persisted; on restart with no exact plan seal rather than reconstruct random/physical choice. Caller cannot choose q/mutationId; retry endpoint accepts exact tuple only, never converts old retry into allocate. New authorized command is distinct, not an automatic retry. Terminal outcome identity is immutable for retained detail. Use effectId = 'f1:' + mutationId (private opaque reference; not game card identifier).

After reclaim, **permanent** D1 acked_through and sealed_through plus DO confirmedAckThrough/allocatedHigh reject q<=ack; q below floor cannot register or commit. Rewriting an old mutationId to a higher q fails prefix CHECK; typed interface refuses to issue an old attempt for a new q. No promise of dedup of deliberately new HTTP user commands or identical semantic inputs as different legal actions. External request retry with no retained exact result returns explicit ambiguous/stale + fresh authorized read, never replays automatically. Do not store unbounded mutation IDs/digests/tombstones. The two monotonic watermarks are the durable tombstone for pruned detail. No room UUID reuse, no reset or downgrade, no protected physical delete in initial rollout. Finished games keep control active for legitimate reads, not retired. If a future Owner-authorized retirement is designed, first stop admissions and seal all intents, verify terminal canonical state and no live Work/lease, durable DO terminal coverage and confirmedAck=allocatedHigh=high=floor=ack, then exact active→retired control CAS and preserve UUID/DO tombstone indefinitely (retired reads/writes fail closed). No actual retirement, physical deletion or global retention budget authorized by FND-PROOF-01. Capacity/storage policy for number of protected rooms and any eventual retention beyond room lifetime is a separate activation gate; no unbounded per-effect log.

### 13.2 Batch syntax and outcome contract (fixed proof executor)

All SQL below static templates; named symbols in doc compile to positional ?NNN binds, reuse a slot for repeated name in a statement, never concatenate inputs, table/kind variants selected by closed enum. Each prepared statement independently bound; D1Database.batch on actual primary DB, no manual BEGIN/COMMIT, no JS branch between its statements. Metadata scratch q=0, game q=permit.sequence; step numbers unique. First statement B(1,NOT EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid=:R)) evaluated before its own insert; step0 only after B. A(n,k) and B(n,predicate) exactly as §4; A immediately after DML, compare required cardinality in same transaction (use A(n, value-of-step10) only where explicitly conditional). No A after cleanup because it would recreate scratch; DELETE own scratch then SELECT exact receipt/control, scratch count=0 as sanity proof. An assertion failure/constraint abort must roll back entire batch including scratch and receipt; verify in real D1. No interposed assertion before a changes()-dependent statement; replace stop audit marker with explicit stored winning step in future W15. Use exact old values with IS null-safe compare.

Define reusable static predicate T:
```sql
EXISTS(SELECT 1 FROM canonical_room_control c
 JOIN rooms r ON r.id=c.room_uuid
 JOIN canonical_write_permit p ON p.room_uuid=c.room_uuid
 WHERE c.room_uuid=:R AND c.protocol=1 AND c.lifecycle='active'
 AND c.scheduler_initialized=1 AND r.write_protocol=1
 AND p.sequence=:q AND p.mutation_id=:m AND p.intent_digest=:d AND p.operation_kind=:k
 AND p.state='registered' AND :q>c.sealed_through AND :q<=c.reserved_high)
```
F = T plus c.scheduling_revision=:expectedS, exact r.status/phase IS :oldPhase/turn_epoch/pending_json IS :oldPending, fixed operation-specific current authority and domain predicate, and any required current ActionRevision/actor/context proved by the same coherent pre-read inputs with S and byte-fenced old dependency rows inside D1. ActionRevision is not replaced by S: the existing route computes/checks it before the plan; the in-batch S and exact old dependencies fence the computation. No claim W19 or W02 has an ActionRevision requirement where current source does not. For proof-specific action-context negative use actual W07 current context captured from legal fixture, compare submitted revision/actor/window using existing route policy before grant; additionally mutate current dependency between plan and D1, verify F rejects. No new game rules. All effective game proof operations initially S+1/P+1; verify bounds before physical effects. Metadata never bumps S/P.

```ts
type AttemptResult =
 | {kind:"committed"; tuple:Permit; s:number; p:number; effectId:string}
 | {kind:"no_effect"; tuple:Permit; s:number; p:number; reason:"identical"|"conflict"|"closed"|"stale"|"denied"|"cancelled"}
 | {kind:"sealed_uncommitted"; tuple:Permit}
 | {kind:"retired_unknown"; roomUuid:string; sequence:number}
 | {kind:"unknown"; tuple:Permit}
 | {kind:"blocked"; code:string};
```
A rolled-back transaction is an execution observation, NOT a durable AttemptResult. For example, required P0 after R1 causes entire batch rollback; pre-existing registered permit stays registered, no receipt is written. An actual D1 error can be ambiguous to caller; even a read showing registered only proves no terminal receipt at that read's linearization point, not that no in-flight commit can subsequently win. Never return durable no_effect from a thrown/rolled-back batch, and never claim failure/no-cost from network timeout. Only a successfully committed receipt transaction (or exact immutable retained receipt read) yields committed/no_effect. Receipt lookup uses one batch: SELECT room/control/invalid scratch flag, SELECT permit WHERE room_uuid=:R AND sequence=:q; if q<=ack return retired_unknown without inferring effect; if q>high and known allocated DO map entry, not_registered (internal only), if q<=high but missing above ack => corruption; if retained tuple differs blocked; if exact registered => open; if terminal exact receipt authoritative. An absent/retired/mismatched room/protocol/control is blocked or retired_unknown, no fallback. No re-register from unknown response. Never expose receipt/credential/digest/card data to client.

**Winning GAME**: B1, INSERT scratch step0 value1 CASE WHEN F AND counters safe THEN1 ELSE0 END; required exact DML+As, assert physical effects/next owner; §4 revision UPDATE CAS/A90 and committed receipt UPDATE/A91; cleanup then read. For local proof W19/W02 lobby next human wait is proven from persisted lobby status/current roster/pending null/no autonomous action; W07 inserts only private choice, next window settle/wait descriptor is proven separately from coherent pending and submission set; no card consumed. Test setup PROOF.seed below never production registry.

**Durable no_effect**: independent batch, never GAME scope for the standalone result. B1, B2(T AND exact fixed reason predicate), then:
```sql
UPDATE canonical_write_permit SET state='no_effect',reason=:reason,
 committed_s=(SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=:R),
 committed_p=(SELECT projection_revision FROM canonical_room_control WHERE room_uuid=:R)
WHERE room_uuid=:R AND sequence=:q AND mutation_id=:m AND intent_digest=:d
 AND operation_kind=:k AND state='registered'
 AND EXISTS(SELECT 1 FROM canonical_room_control c WHERE c.room_uuid=:R
  AND c.lifecycle='active' AND :q>c.sealed_through AND :q<=c.reserved_high);
```
A3=1, cleanup/read. Reason is fixed enum supplied by selected builder, not arbitrary client value. For identical/conflict/closed use W19/W07 exact predicates §13.3. For losing S CAS only, if an exact original tuple is still registered and currently authorized principal is proved, B2 includes c.scheduling_revision<>:originalExpectedS and current member selection predicate; receipt reason stale, S/P actual current, NO domain write. Do NOT label general failed effect as stale/no_effect: a required-row failure, ambiguous network result, uncertain current domain/auth or missing plan goes through private DO revocation + definitive seal; wrong token external returns existing denial, never private receipt. Internal denied/cancelled reasons reserved; proof does not fabricate them. If later terminalization loses to commit/seal, its assertion aborts; reconcile exact receipt/floor. D1 serialization chooses one outcome, cannot overwrite. No blind retry. Only one bounded W07 fresh replan allowed when exact prior receipt is retained and shows sealed_uncommitted or no_effect(stale), current authorized original legal choice/context revalidated, new q/m/d, same immutable choice; do not retry from retired_unknown, conflict, closed, committed, failed effect or generic denied. Other operations never automatically repeat physical effect. No raw attempt resurrection after pruning.

### 13.3 Exact proof operations (preserve current actor/rules)

W19 source route.ts L12742–12749: sessionPlayers[0] in seat order, lobby, boolean ready, no host-only check. Current selection must be reconstructed from actual rows under same batch, not cached auth, no role restriction on ordinary member. Static predicate M:
```sql
EXISTS(SELECT 1 FROM players p WHERE p.room_id=:R AND p.id=:actor AND p.token_hash=:hash
 AND p.id=(SELECT id FROM players WHERE room_id=:R AND token_hash=:hash ORDER BY seat LIMIT 1))
```
For W19 F includes M, lobby, oldReady (read from same current selected player), requested integer0/1. GAME:
```sql
UPDATE players SET ready=:ready
WHERE room_id=:R AND id=:actor AND token_hash=:hash
 AND id=(SELECT id FROM players WHERE room_id=:R AND token_hash=:hash ORDER BY seat LIMIT 1)
 AND ready IS :oldReady AND ready IS NOT :ready
 AND EXISTS(SELECT 1 FROM rooms WHERE id=:R AND write_protocol=1 AND status='lobby');
```
A10=1, B11 exact current selected P ready=:ready, room still lobby with pending null/turn absent for fixture, A90/A91. Same-value standalone no_effect reason identical uses T + M + current room lobby + actual selected ready=:ready + current expectedS/old domain; zero player/room/activity/S/P writes. Current playing or lost authorization returns stale/denied, never another seat. Proof case ordinary nonhost joins as seat1 and changes own ready; host and other member unchanged; shared Test token picks first current ordered seat exactly like legacy. Wrong-token or wrong actor fails; no host-only change. W01.join proof setup uses §4 exact insert with capacity/min/max/seat/current UUID/lobby/non-test and no collision. No cross-request create dedup.

W02.enableAllBot source L11599–11615. Same server capability flags, host current token, human non-test seated, sole seated roster, current room lobby/non-test. F contains room.host_player_id=:host and EXISTS exact current host id/hash/seat/ready/alive/controller_type='human'/is_test_player=0; COUNT seated=1. §4 literal R UPDATE + A10=1 then P UPDATE + A20=1, B21 exact R flags/preset/rev and host seat=-1, ready1/alive0/is_test1/controller_type test; no fake Bot Work, no changed deck/log. Inject required P0 by binding impossible oldSeat ONLY to P UPDATE after valid GAME witness (explicit test fixture fault, not normal operation); R must roll back, registered permit unchanged. Second test real BEFORE UPDATE trigger RAISE(ABORT) on protected P for fixture ID; remove trigger only in isolated local test store. On either fail do not claim no_effect; run seal. Wrong host, missing flag or extra seated player rejected before effects. Explicit nonhost W19 allowed, nonhost W02 denied: separate semantics.

W07 shared and Negation source route L12797–12802 ActionRevision/context, L12848–12938 outer eligibility/late pass, private-response-window-store.ts existing insertion/parser, game/shared-response-window.ts parsePrivateWindowSubmission. Existing legal context + actual normalized choice verified from coherent room/roster/own physical card and current parsed window, exact expected S, old pending bytes, actor authorization. For proof use member and authorized controlled-seat cases from actual existing legal shared/Negation fixtures (§16); no live Bot or settlement port. Preserve outer route precedence (authorization/context/late pass before helper duplicate). No fake eligibility from table row, no early settlement or payment in proof. Current shared eligibility/faction and provider use legal existing fixture with response/intent chosen by actual route; Negation actor alive/seatOrder, provider negation_card and exact held card. Test-only fixed planner uses captured legal fixture baseline + exact current row bytes/actor/choice; a plan outside fixture whitelist is rejected. Production port must reuse actual route's full resolver, not fixture policy. Server clock sample :now from proof-only deterministic injected clock (normal production Date.now semantics sampled before SQL), not client. At deadline equality no new submission. A late outer route pass remains separate existing W08 settlement path, not inserted or invented pass. Preserve normalized equality from actual parser, Shared parsed-valid lock vs Negation row presence; malformed own row blocked, no overwrite or silently classify identical.

Select exactly one of these static statements (shared table key includes room; Negation global window/player key). F requires actual current legal actor/window/old pending/expected S/current auth, frozen fixture current relevant actor/roster rows and held-card bytes; for W07 conditional path permit eligible open outer request, but helper time may reach deadline by write. Shared:
```sql
INSERT INTO shared_response_window_submissions(room_id,window_id,player_id,submission_json,created_at)
SELECT :R,:window,:actor,:choiceJson,:now
WHERE EXISTS(SELECT 1 FROM rooms r WHERE r.id=:R AND r.write_protocol=1
 AND r.phase IN('response','dying') AND r.pending_json=:oldPending
 AND json_extract(r.pending_json,'$.kind')='shared_response_window'
 AND json_extract(r.pending_json,'$.windowId')=:window
 AND json_extract(r.pending_json,'$.settlement') IS NULL
 AND json_extract(r.pending_json,'$.deadline')>:now)
 AND NOT EXISTS(SELECT 1 FROM shared_response_window_submissions x
 WHERE x.room_id=:R AND x.window_id=:window AND x.player_id=:actor);
```
Negation: replace both table occurrences with negation_window_submissions, phase='response', kind='negation_window', remove x.room_id=:R AND from NOT EXISTS; retain R in inserted row. Plain INSERT SELECT, no OR IGNORE. Immediate capture:
```sql
INSERT INTO canonical_tx_step(room_uuid,sequence,step_id,value,ok)
 VALUES(:R,:q,10,changes(),CASE WHEN changes() IN(0,1) THEN 1 ELSE 0 END);
```
B11 predicate: step10=1 AND exact inserted row R/window/actor/choiceJson/created_at=now exists; OR step10=0 AND fixed no_effect proof. At pre-read capture own unique key row including room_id, raw bytes/created_at. If exists parse with existing parser; compute fixed reason identical/conflict by normalized semantic equality. For zero B11 requires exact old same-room row bytes/time still present and no cross-room key conflict, old pending open at outer-check time. For closed (no prior row) require NOT EXISTS exact PK at commit, exact current pending/phase, deadline<=:now and proof outer request was legal before cutoff; fixed reason closed. Unexpected inserted competing row, malformed row or Negation cross-room unique victim => abort and seal/reconcile, not bogus no_effect. Independent W07 S conflict uses the single bounded replan rule §13.2. Do not pass a user-supplied reason, old raw bytes or clock. In the same batch:
```sql
UPDATE canonical_room_control SET scheduling_revision=scheduling_revision+1,projection_revision=projection_revision+1
 WHERE room_uuid=:R AND protocol=1 AND lifecycle='active'
 AND scheduling_revision=:expectedS AND :q>sealed_through
 AND scheduling_revision<9007199254740991 AND projection_revision<9007199254740991
 AND EXISTS(SELECT 1 FROM canonical_tx_step WHERE room_uuid=:R AND sequence=:q AND step_id=10 AND value=1);
INSERT INTO canonical_tx_step(room_uuid,sequence,step_id,value,ok)
 VALUES(:R,:q,90,changes(),CASE WHEN changes()=(SELECT value FROM canonical_tx_step
 WHERE room_uuid=:R AND sequence=:q AND step_id=10) THEN 1 ELSE 0 END);
UPDATE canonical_write_permit SET
 state=CASE WHEN (SELECT value FROM canonical_tx_step WHERE room_uuid=:R AND sequence=:q AND step_id=10)=1 THEN 'committed' ELSE 'no_effect' END,
 effect_id=CASE WHEN (SELECT value FROM canonical_tx_step WHERE room_uuid=:R AND sequence=:q AND step_id=10)=1 THEN :effectId ELSE NULL END,
 reason=CASE WHEN (SELECT value FROM canonical_tx_step WHERE room_uuid=:R AND sequence=:q AND step_id=10)=0 THEN :fixedReason ELSE NULL END,
 committed_s=(SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=:R),
 committed_p=(SELECT projection_revision FROM canonical_room_control WHERE room_uuid=:R)
 WHERE room_uuid=:R AND sequence=:q AND mutation_id=:m AND intent_digest=:d AND operation_kind=:k AND state='registered';
```
A91=1; cleanup/read. For a verified no_effect with counter at MAX use standalone receipt path (no GAME witness or bump); otherwise proof GAME witness checks both counters <MAX. For zero path require no other domain DML, physical card zones unchanged, next current window unchanged; receipt captures current S/P unchanged. The actual chosen W07 no_effect result must not be inferred from INSERT count alone. Test both actual PKs, deadline, legal conflicting intent and other-seat privacy. No W08 physical settlement in this task; later W08 exact branch contract must use distinct permit and real winner proof.

## 14. F1.10 — DO allocation, sealing, retention and fleet fence

### 14.1 Initialization and finite state machine (supersedes §4/§5 conflicting latch/ACK text)

D1 control bootstrap transaction §4 first-create exception only existing no-autonomous-obligation lobby; exact R1+host P1+control1 and current binding, active S=P=1, high/floor/ack=0,latch0. B absence room UUID, code, control and scratch, bootstrap scope, exact room+host and pending null/turn null/one seated host. Code collision fails entire D1 batch; retry different generated code only after definitive rollback of same in-process create (no cross-HTTP replay). Lost ACK reads exact UUID/host/hash/status/control; no other UUID admitted as retry. Autonomous first-create NOT included; would need separate UUID prearm/bootstrap permit contract and Owner decision before supported activation. Orphan active control is invalid, no auth, no repair/delete by normal path.

**Fix latch order:** previous F1.9 first register could set latch while allocation already existed. New order before ANY sequence:
1. Actual DO identity namespace.idFromName(room.id) (worker/bot-progress.ts L223/233/266); coherent D1 read active/protected actual lobby S=P=1, latch0, high=floor=ack=0, no scratch/permit, exact room UUID/code, one valid initial host. No other way to initialize. Serialize and write initial durable empty record (allocatedHigh=coveredThrough=confirmedAckThrough=0, coveredS=1, initState='awaiting_latch', generation=1, exact no-obligation lobby witness) and alarm per shared persist (init recovery due <=now+10000). Only after actual durability, D1 latch-only transaction B1(no scratch), B2 exact above, UPDATE below A3=1; cleanup/read:
```sql
UPDATE canonical_room_control SET scheduler_initialized=1
WHERE room_uuid=:R AND protocol=1 AND lifecycle='active' AND scheduler_initialized=0
 AND scheduling_revision=1 AND projection_revision=1
 AND reserved_high=0 AND sealed_through=0 AND acked_through=0
 AND EXISTS(SELECT 1 FROM rooms WHERE id=:R AND write_protocol=1 AND status='lobby' AND pending_json IS NULL AND turn_seat IS NULL)
 AND NOT EXISTS(SELECT 1 FROM canonical_write_permit WHERE room_uuid=:R);
```
2. Read exact D1 latch1 then persist initState='ready' before allocation. Lost latch response read D1; same durable awaiting record + latch1 completes init. Latch0 with missing state allowed only verified pristine lobby; no allocation could ever have occurred. Latch1 with missing/corrupt DO record ALWAYS fail closed even high=0; no reinit from floors. If empty record is lost after D1 latch, block not reuse. No q is allocated before latch is confirmed. If D1/read error do not initialize. No S/P bump.
3. New state record key canonical-f1-v1, private on existing SQLite DO: {version:1,roomUuid,roomCode,initState,generation,allocatedHigh,coveredThrough,confirmedAckThrough,coveredS,entries:[{sequence,mutationId,intentDigest,operationKind,expiresAt,disposition:allocated|registered|revoked|terminal}],descriptor,ackPending,recoveryDue,failures,blocked}. All safe counters, ordered contiguous entries confirmedAck+1..allocatedHigh, length<=32, exact q/m validation; no plan/credential/card IDs. Invariant confirmedAck<=coveredThrough<=allocatedHigh; D1 ack<=coveredThrough and high<=allocatedHigh; D1 floor<=high, D1 high>=confirmedAck; ack>=confirmedAck; D1 receipt exact for every unacked q<=high; no missing allocated tuple. D1 high beyond local or D1 ack beyond coveredThrough => blocked corruption, no capacity; don't silently rebuild. Entry receipt identity retained until D1 ACK confirmation (bounded 32; terminal result body in D1 only). Generation increments on each new authority/wake mutation, safe int; never wrap; stale callback compares captured generation+tuple before modifying current state. Generation mismatch cannot clear wake; recover via current state reread.

Allocation under existing serializer, verify latch1/init ready, no blocked, allocatedHigh-confirmedAck<32 and <MAX. Choose next q and nonce/digest once, append immutable map entry, expiresAt=now+10000 (existing mutation bound; not game timeout). Persist map+one alarm before register/grant; no grant on failure. D1 register:
```sql
INSERT INTO canonical_write_permit(room_uuid,sequence,mutation_id,intent_digest,operation_kind,state)
 SELECT :R,:q,:m,:d,:k,'registered' FROM canonical_room_control c
 WHERE c.room_uuid=:R AND c.protocol=1 AND c.lifecycle='active' AND c.scheduler_initialized=1
 AND c.reserved_high=:q-1 AND :q>c.sealed_through AND :q-c.acked_through<=32
 AND EXISTS(SELECT 1 FROM rooms WHERE id=:R AND write_protocol=1);
UPDATE canonical_room_control SET reserved_high=:q
 WHERE room_uuid=:R AND protocol=1 AND lifecycle='active' AND scheduler_initialized=1
 AND reserved_high=:q-1 AND :q>sealed_through AND :q-acked_through<=32;
```
B1 before both, A2=1 immediately after INSERT, A3=1 immediately after UPDATE, cleanup/SELECT exact tuple. On lost register response, primary receipt read; exact registered + current nonrevoked durable tuple => same grant; otherwise reconcile/close. If q>high and known map entry not_registered, register only that exact existing allocated attempt while valid; never allocate another for same unknown command. If earlier q missing registration, do not grant later q; either register earlier exact or seal contiguous prefix with known tuples. No unexplained gaps. At cap32 no eviction, 33rd rejected until D1 confirmed ACK; seal alone no capacity. Expiry marks local entry revoked and requests seal; cannot itself deny D1 commit that already serialized first.

**Seal** only existing DO private current serialized map. Pick longest contiguous prefix F+1..T of terminal or explicitly revoked entries (not simply now-expired without revoke); known full tuple each. F=D1 floor freshly read. Missing/invalid gap blocks; no guessed tombstone. Metadata batch B1 no scratch, B2 active/latch1/protected/old floor=F/ack<=F/T>F/T<=allocatedHigh supplied from durable map/T-ack<=32; for each q fixed ordered statements:
```sql
INSERT INTO canonical_write_permit(room_uuid,sequence,mutation_id,intent_digest,operation_kind,state)
 SELECT :R,:q,:m,:d,:k,'sealed_uncommitted' FROM canonical_room_control c
 WHERE c.room_uuid=:R AND c.lifecycle='active' AND c.scheduler_initialized=1
 AND c.sealed_through=:F AND c.reserved_high=:q-1 AND :q-c.acked_through<=32
 AND NOT EXISTS(SELECT 1 FROM canonical_write_permit WHERE room_uuid=:R AND sequence=:q);
-- B exact tuple exists with any allowed state; missing q<=old high is corruption
UPDATE canonical_room_control SET reserved_high=CASE WHEN reserved_high<:q THEN :q ELSE reserved_high END
 WHERE room_uuid=:R AND lifecycle='active' AND scheduler_initialized=1
 AND sealed_through=:F AND reserved_high>=:q-1 AND :q-acked_through<=32;
-- A=1
UPDATE canonical_write_permit SET state='sealed_uncommitted'
 WHERE room_uuid=:R AND sequence=:q AND mutation_id=:m AND intent_digest=:d
 AND operation_kind=:k AND state='registered';
-- B exact terminal tuple
```
B/A step IDs 10+3i,11+3i,12+3i for i=0..n-1; B200 exact count T-F terminal in interval and high>=T; UPDATE control floor=T WHERE old F/active/latch1/high>=T/T-ack<=32 A201=1; cleanup; SELECT current control and exact ordered terminal rows in interval. No S/P change, no terminal receipt overwrite. At most 32 entries; six statements per entry (INSERT,B,UPDATE,A,UPDATE,B); exact count 6n plus initial2/final3/cleanup1/read2 = 6n+8, max200; per statement <=100 bound variables and <100KB, measure real local acceptance, STOP if batch limit. Commit/no_effect before seal preserved; seal first blocks later commit/register. Repeat lost seal response reads floor and exact retained receipts, if floor>=T no new mutation, if partial overlap rebuild only remaining known range; if pruned never infer result. First unregistered q tombstone now latch already1. No terminalization of future sequence not in durable map.

**Coverage/ACK:** after definitive seal, consistent primary D1 batch control.S, room, ordered players, current relevant shared/Negation rows and Work/lease facts; select existing canonical legal descriptor (terminal/human_wait/bot_action/server_due/server_immediate/blocked), no phase-only proof, no new human default. For narrow proof exercise known legal fixture descriptor (not production all-mode classifier port). Verify exact terminal tuple list and every receipt s<=observed S (sealed-uncommitted has null s). Inside serializer re-read generation/map, reject stale results; persist coveredThrough=T, coveredS=observedS, descriptor and next wake/ACK recovery together BEFORE D1 ACK or Queue ACK. If later allocation/new S occurs, its durable prearm and earliest alarm remain; never treat old cover as latest. Stable idle requires fresh current S equality, no unresolved intent/gap/ACK, no legitimate Bot/server obligation or live Work/lease; A1 remains critical on unproved idle. If newer map or generation observed, recompute/retain wake; never clear current alarm from stale callback. No D1 transaction held across DO/Queue I/O.

D1 ACK transaction fixed B1(no scratch), B2 active protected latch1, a=exact old ack, a<A<=floor, coveredS<=currentS, terminal receipt count A-a and no committed_s>coveredS (incl no_effect); exact receipt tuple list verified by private DO from durable coverage and one primary read, no user ACK endpoint. Then:
```sql
UPDATE canonical_room_control SET acked_through=:A
WHERE room_uuid=:R AND lifecycle='active' AND scheduler_initialized=1
 AND acked_through=:a AND :A<=sealed_through;
-- A3=1
DELETE FROM canonical_write_permit WHERE room_uuid=:R AND sequence>:a AND sequence<=:A
 AND state IN('committed','no_effect','sealed_uncommitted');
-- A4=A-a
```
cleanup, SELECT control; D1 cannot independently inspect DO storage, so private call path verifies durable proof. ACK<=a is idempotent read, no delete; a<A mismatch re-read, if D1 ack>coveredThrough block. Confirm D1 readback in DO then persist confirmedAckThrough=A and remove exact prefix; never remove unresolved or unconfirmed entries. Lost ACK read exact watermark; D1 ack can advance while DO map still retained, no capacity until confirmed durable. Retry horizon = live 10s execution grant; receipt details retained until definitive seal+durable scheduler cover+D1 ACK (not wall TTL, may be reclaimed immediately; no guaranteed old result). If old result pruned, return retired_unknown, fresh authorized read, never replay. <=32 outstanding across all allocated/unregistered/registered/sealed-unacked/ACK-unconfirmed entries and <=32 persisted D1 permit rows per room after each successful batch. No age-only GC, no unresolved eviction, no historical result re-creation.

Use single alarm arbitration §12 and existing mutationTail. Explicit state transitions under same serializer; no lock across D1/Queue calls; capture generation and revalidate after await. All storage.put + one setAlarm/deleteAlarm issued synchronously before await (existing SQLite coalescence assumption must be actually tested); no grant/ACK if durability not established. Select min(existing nextAlarmAt(v2), unresolved grant expiry, seal/ACK retry, legal next wake). Alarm preflight checks F1 map before terminal or missing-v2 legacy cleanup. Re-arm recovery before external I/O. Initial retry then +1/+2/+5 seconds for F1 closure only, bounded; after exhaustion persist blocked failure, retain map/current wake where possible, no grant/ACK or healthy idle, surface critical failure and existing retry/authorized repair. Never tight retry or invent human decision; do not explicitly delete outstanding alarm on failure. Queue ACK selected initial rule: only after durable cover + D1 ACK confirmation + valid next alarm or proven current wait/terminal; a stale/deferred delivery may ACK only on current durable cover proof of its exact ticket/ordinal. D100 ordinal/final grace unchanged. Legacy direct alarm delete branches remain unchanged when no F1 record; with F1 record arbitrate, no independent delete. No new DO class in deployed code, no production integration in proof.

### 14.2 Old Worker/in-flight protection and safe rollback

Canonical §3 12 BEFORE triggers protect room/player/shared/Negation I/U/D, OLD/NEW identity, all actual unique-key victims incl legacy OR REPLACE, cross-room references, existing 0007 nested activity and 0004 audit. A raw old writer cannot fabricate uncommitted scope; even an in-flight legacy read that begins before activation cannot write a protected UUID or replace protected code/seat/window afterward. Batch proof requires old R/P/H/N raw operations on protected state rejected, unchanged legacy rows, no side effects. Actual old code can also touch operational/audit state (worker/bot-test-lifecycle.ts L238–256, bot-driver.ts L238/801/1875–1888, route.ts L513–520/5841–47/6430–32). These paths can disrupt closure even if canonical rows safe. Select **additional operational fence** as part of eventual inactive schema, not permission to port those operations in proof; implement exact candidate in local proof to verify old writer negatives. Scope value4 seq0 only for fixed operational executor, active protected latch1 and room match; no canonical table guard accepts scope4. GAME scope can include related exact Work/lease/audit effects of its typed operation. No protected operational raw bypass.

```sql
CREATE VIEW canonical_operational_scope AS
 SELECT x.room_uuid FROM canonical_tx_step x
 JOIN canonical_room_control c ON c.room_uuid=x.room_uuid JOIN rooms r ON r.id=c.room_uuid
 WHERE x.step_id=0 AND x.sequence=0 AND x.value=4 AND x.ok=1
 AND c.protocol=1 AND c.lifecycle='active' AND c.scheduler_initialized=1 AND r.write_protocol=1;
CREATE VIEW canonical_related_scope AS
 SELECT room_uuid FROM canonical_game_scope UNION SELECT room_uuid FROM canonical_operational_scope;
```
Exact trigger generator below is a compile-time static SQL expansion (not runtime or user-provided identifiers). Define P(x)=EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=x), O(x)=EXISTS(SELECT 1 FROM canonical_related_scope WHERE room_uuid=x). Substitute x as SQL OLD.room_id/NEW.room_id, never bind identifiers. For bot_work, collision C is "w.decision_id=NEW.decision_id OR (w.room_id=NEW.room_id AND w.bot_id=NEW.bot_id AND w.action_revision=NEW.action_revision)"; identity change I is "OLD.decision_id IS NOT NEW.decision_id OR OLD.room_id IS NOT NEW.room_id OR OLD.bot_id IS NOT NEW.bot_id OR OLD.action_revision IS NOT NEW.action_revision". For bot_room_scheduler, collision C "w.room_id=NEW.room_id"; I "OLD.room_id IS NOT NEW.room_id". For each table t, PK equality K = w.decision_id=OLD.decision_id or w.room_id=OLD.room_id respectively:
```sql
CREATE TRIGGER canonical_<t>_insert_guard BEFORE INSERT ON <t>
WHEN (P(NEW.room_id) OR EXISTS(SELECT 1 FROM <t> w WHERE (C) AND P(w.room_id)))
 AND NOT (P(NEW.room_id) AND O(NEW.room_id) AND NOT EXISTS(SELECT 1 FROM <t> w WHERE (C)))
BEGIN SELECT RAISE(ABORT,'canonical_operational_insert_blocked'); END;
CREATE TRIGGER canonical_<t>_update_guard BEFORE UPDATE ON <t>
WHEN EXISTS(SELECT 1 FROM <t> w WHERE (C) AND NOT (K) AND P(w.room_id))
 OR ((P(OLD.room_id) OR P(NEW.room_id)) AND ((I) OR NOT O(OLD.room_id)
 OR EXISTS(SELECT 1 FROM <t> w WHERE (C) AND NOT (K))))
BEGIN SELECT RAISE(ABORT,'canonical_operational_update_blocked'); END;
CREATE TRIGGER canonical_<t>_delete_guard BEFORE DELETE ON <t>
WHEN P(OLD.room_id) AND NOT O(OLD.room_id)
BEGIN SELECT RAISE(ABORT,'canonical_operational_delete_blocked'); END;
```
Protected operational insertion must use plain conditional INSERT SELECT WHERE NOT EXISTS (no OR IGNORE/REPLACE; future exact port), guarded current Work/lease proof; duplicate case explicitly classified. Scope4 cannot touch canonical tables, no S/P bump for actual operational-only effect. Existing legacy writes stay unchanged unless attempting protected collision. Future W17 exact lease/work CAS and budget reservation A(W1)+A(L1), current genuine Bot identity, required row assertions; do not delegate exact port to proof. For game_audit, choose immutable protected audit history in initial candidate, permit scoped INSERT incl intentional same-room duplicate event key from existing 0004 INSERT OR IGNORE, reject raw protected and cross-room collisions. Literal:
```sql
CREATE TRIGGER canonical_game_audit_insert_guard BEFORE INSERT ON game_audit
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id)
 OR EXISTS(SELECT 1 FROM game_audit a WHERE (a.id=NEW.id OR (a.room_id=NEW.room_id AND NEW.event_key IS NOT NULL AND a.event_key=NEW.event_key))
 AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=a.room_id)))
 AND NOT (EXISTS(SELECT 1 FROM canonical_related_scope WHERE room_uuid=NEW.room_id)
 AND NOT EXISTS(SELECT 1 FROM game_audit a WHERE a.id=NEW.id AND a.room_id<>NEW.room_id))
BEGIN SELECT RAISE(ABORT,'canonical_audit_insert_blocked'); END;
CREATE TRIGGER canonical_game_audit_update_guard BEFORE UPDATE ON game_audit
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid IN(OLD.room_id,NEW.room_id))
 OR EXISTS(SELECT 1 FROM game_audit a WHERE (a.id=NEW.id OR (a.room_id=NEW.room_id AND NEW.event_key IS NOT NULL AND a.event_key=NEW.event_key))
 AND a.id<>OLD.id AND EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=a.room_id))
BEGIN SELECT RAISE(ABORT,'canonical_audit_update_blocked'); END;
CREATE TRIGGER canonical_game_audit_delete_guard BEFORE DELETE ON game_audit
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id)
BEGIN SELECT RAISE(ABORT,'canonical_audit_delete_blocked'); END;
CREATE TRIGGER canonical_audit_scope_insert_guard BEFORE INSERT ON audit_scope
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id)
 OR EXISTS(SELECT 1 FROM audit_scope s JOIN canonical_protected_uuid p ON p.room_uuid=s.room_id WHERE s.id=NEW.id))
 AND NOT (EXISTS(SELECT 1 FROM canonical_related_scope WHERE room_uuid=NEW.room_id)
 AND NOT EXISTS(SELECT 1 FROM audit_scope WHERE id=NEW.id))
BEGIN SELECT RAISE(ABORT,'canonical_audit_scope_insert_blocked'); END;
CREATE TRIGGER canonical_audit_scope_update_guard BEFORE UPDATE ON audit_scope
WHEN (EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid IN(OLD.room_id,NEW.room_id))
 OR EXISTS(SELECT 1 FROM audit_scope s JOIN canonical_protected_uuid p ON p.room_uuid=s.room_id WHERE s.id=NEW.id AND s.id<>OLD.id))
 AND (OLD.id IS NOT NEW.id OR OLD.room_id IS NOT NEW.room_id OR NOT EXISTS(SELECT 1 FROM canonical_related_scope WHERE room_uuid=OLD.room_id))
BEGIN SELECT RAISE(ABORT,'canonical_audit_scope_update_blocked'); END;
CREATE TRIGGER canonical_audit_scope_delete_guard BEFORE DELETE ON audit_scope
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id)
 AND NOT EXISTS(SELECT 1 FROM canonical_related_scope WHERE room_uuid=OLD.room_id)
BEGIN SELECT RAISE(ABORT,'canonical_audit_scope_delete_blocked'); END;
```
No new privileged audit enable/reset path; initial protected raw audit_scope retarget/global delete blocked, actual W20 privileged compatibility must be designed/approved before activation if currently supported reachable. Test-only scope4 may insert exact id1/room_uuid in fresh isolated DB to exercise actual 0004 trigger; then explicit scoped delete A1 before next room. No production audit policy change authorized. Existing trigger OR IGNORE same-room duplicate is allowed only within typed scope and fixed existing trigger, no generic protected REPLACE. Verify actual physical schemas and recursive trigger semantics, protected raw collisions including legacy→protected, protected audit marker and Work/lease raw mutation; STOP on discrepancy. Global rate buckets / sqlite_sequence / test reset/maintenance entrypoints not safe via row-UUID guard alone: protected rollout requires actual fleet exclusion and capability/maintenance shutdown, no reset, global cleanup or direct privileged SQL. Do not claim all operational paths ported or protected by trigger alone. If GPP regards operational/audit guard extension as shared change, submit concrete scope/compatibility delta for adjudication before rollout; local mechanism test can validate fail-closed negatives within ADR §10 old/inflight requirement. No material authority.

Deployment sequence (§9 retained): sole append-only formal Production migration after local proof and separate Owner permission (historical DEV local replay only under §17), protocol-aware inactive Worker first; schema absent explicit legacy-only capability; after schema installed explicit protocol0 no control legacy; protected invalid/unknown block. All actual old serving Worker/DO/Queue versions and delayed tickets, old in-flight commands, scheduled maintenance, global resets and privileged paths identified at activation; verify no old binary can serve protected reads/execute uncontrolled operational paths, no old in-flight write can cross UUID scope, active protected writer coverage and current grant/continuation/rollback evidence on Main. DB guard remains installed even rollback. Deployment success or traffic=100% alone not proof old DO/queued/inflight excluded; require version-bound serving identity and controlled drain/fence including old tickets and old requests, no guessed sleep. Do not enable protected mode while any reachable unsupported writer or read/recovery path. Legacy existing rooms remain legacy; disable new admission if rollback, retain compatible protocol-aware binary/guards/metadata/DO state for existing protected rooms, return 503 unavailable capability rather than downgrade; no guard removal/drop/reset/old incompatible binary. Retirement/retention and privileged audit scope remain separate activation decisions.

## 15. F1.10 — actual UX3 D22.80 read-interface alignment

One canonical/read-control.ts shared predicate; one existing WP1 read-snapshot.ts owns batching/viewer policy. No duplicate reader or hidden independent queries. Provide composable bound statement and pure validator, not a function that does a hidden DB round trip:
```ts
type ReadControlRow = { room_uuid:string; room_protocol:number; control_protocol:number|null;
 lifecycle:string|null; projection_revision:number|null; invalid_scope:0|1 };
type Control = {kind:"legacy"; roomUuid:string; protocol:0}
 | {kind:"protected"; roomUuid:string; protocol:1; projectionRevision:number}
 | {kind:"missing"|"unsupported"|"invalid_control"};
function prepareReadControl(db:D1Database,input:{code:string;expectedRoomId:string|null}):D1PreparedStatement;
function validateReadControl(rows:readonly ReadControlRow[]):Control;
```
Exact shared statement:
```sql
SELECT r.id AS room_uuid,r.write_protocol AS room_protocol,c.protocol AS control_protocol,
 c.lifecycle,c.projection_revision,
 CASE WHEN EXISTS(SELECT 1 FROM canonical_tx_step x WHERE x.room_uuid=r.id) THEN 1 ELSE 0 END AS invalid_scope
FROM rooms r LEFT JOIN canonical_room_control c ON c.room_uuid=r.id
WHERE r.code=? AND (? IS NULL OR r.id=?);
```
Any scratch step invalid, not step0 only; zero rows missing, >1 invalid; protocol0 AND no control (all null) AND invalid_scope=0 -> legacy; protocol1 requires control_protocol=1/lifecycle active/P safe nonnegative and invalid_scope=0; protocol0 orphan control, protocol1 missing/mismatched/retired/bootstrap, malformed/unsafe P, unknown -> fail closed; SQL error not legacy. Schema not installed only via explicit agreed legacy-only config/binary, never SQL exception fallback. No S/permit/DO query ordinary established pure read.

Shared grant result (internal, never raw rows): {roomUuid,protocol:1,projectionRevision,effectiveViewerId,currentGrant:{kind:'member'|'test_controller',hostId,controlledSeatIds:sorted distinct IDs,viewerId,visibilityClass},mode,eligible}; denial/missing/invalid variants no private output. UX owns two batch operations in existing read-snapshot.ts, common validator plus current authorization from **actual rows in same batch**, no independent auth query. Metadata includes minimal r.id/status/host_player_id/test_room, ordered player id/seat/controller_type/is_test_player/connected_at and token-match boolean (SELECT CASE WHEN p.token_hash=? THEN1 ELSE0 END); latest bot status ordered updated_at DESC,created_at DESC,decision_id DESC scoped to current room. No full hand/deck/log/submission JSON, no raw hash returned on metadata. Use existing resolveRoomStateViewer policy with a minimal adapter: map token-match true to request-local sentinel 'match', false to 'no-match', pass sentinel as credentialHash to same resolver (never expose/cache either); full resolver uses actual credentialHash and full rows. ControllerOnly = actual test_room and current host seat<0/controller_type='test'/is_test_player, as route L841/9841; preserve actual session selection. Use current host grant; loss of host removes controller privilege but still-valid ordinary member resolved per legacy. Explicit nonempty requested viewer required for optimization, equal current resolver me.id, current seated controlled seat, supported ordinary/test-controller; auto/ambiguous/controller-only/all-Bot observer/diagnostics/trace/anonymous/recovery excluded. Denied explicit viewer 403, missing 404; invalid control 503, no private body/tag/instance. Protected noneligible authorized viewer requires accepted protocol-aware uncached compatibility path or block mode/503, not legacy downgrade. Full batch room/ordered players/own current-window submissions using existing WP1 SQL, control and latest runtime overlay, bind code+expected UUID in each. Only full result attaches request-local RoomReadSnapshot; select own effective viewer row via existing viewerActiveWindowSubmission, never expose other controlled seat's submission. Grant/UUID/protocol/P/effective viewer/mode/schema/config exact equality; server-selected variants, fixed-order nonsecret tuple for scope; one complete metadata+full retry on mismatch then 503; current denial/missing terminal, do not rebind to reused code. No S or raw credential/hash/lease/private fact in key/DTO. Each accepted snapshot linearization point, not immunity against later revocation. Dynamic presence/runtime/timed proof fresh per accepted snapshot, UX owns cache/ETag/clock. Initial UX D22.80 bypass participant-proof candidates; no public sharing/TTL invented, no P-equality 304. No actual cache/HTTP path in proof.

Concrete GET seam per route L16331–16360 outer authenticatedBotRoomIdentity/withBotMutationGuard, inner L10233–10342 five recovery calls. **Future AI-owned integration prerequisite:** classify request by actual current UUID/protocol/auth and accepted pure-read capability before existing mutation preparation; for explicit protocol1 ordinary read proven pure, use read-only WP1 batch/assembly with no recovery invocation and no DO/permit/S; for any recovery needed use accepted protected typed writer/server owner under existing legal rule, mark whole request ineligible for L1/304 even if attempted mutation fails/no_effect. Legacy protocol0 retains exact existing guard/recovery and read counts. Never infer pure from P unchanged/phase/HTTP200; no UX WP2 edit of guard or recovery without accepted AI dependency. Protected unsupported mode must remain inactive or fail closed, not remove legal game behavior. FND-PROOF-01 demonstrates pure batch contract, not full production GET bypass or continuation retirement. Actual compatibility delta aligned, no new cross-domain contradiction on read; UX WP2 depends on accepted Main control/writer capability, not whole D102.

## 16. FND-PROOF-01 final finite local-only execution contract — archived, accepted

[Exact execution contract §16 @3de3ff7f](https://github.com/dmoneyUK/three-kingdoms/blob/3de3ff7f00efc032dd7225a5852730754b30c0b4/docs/AI_PLAYER_F1_FOUNDATION_CONTRACT.md), [complete pre-cleanup copy](https://github.com/dmoneyUK/three-kingdoms/blob/4246133fb20d35e906fa8438cee8ba1c0ae036e6/docs/AI_PLAYER_F1_FOUNDATION_CONTRACT.md#16-fnd-proof-01--final-finite-local-only-execution-contract-design-ready--not-released), baseline correction §17 and F1.13–F1.16 historical index in Design. F1.17 supersedes intermediate approval limits. Accepted local proof is not production source or route coverage.

### 16.1 Mandatory case ledger — immutable reference

[Exact case ledger](https://github.com/dmoneyUK/three-kingdoms/blob/4246133fb20d35e906fa8438cee8ba1c0ae036e6/docs/AI_PLAYER_F1_FOUNDATION_CONTRACT.md#161-mandatory-case-ledger-execute-each-on-both-baseline-stores-unless-noted), both baselines accepted 28 IDs / 23 cases, final diff SHA256 97320fabb83a93b21b6a819d61efbea3ad9d1838f3b10f38181315398e05ce4e; [GPP actual disposition](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7668460931). Preserve production leaf requirements citing these cases, especially BASE-01C D01–06; no blanket re-run or replacement of independent production integration validation. §16.2 retains exact reusable semantics.

### 16.2 Exact fixture composition and integration clarifications (part of FND-PROOF-01, no additional task)

**Capture legal W07 fixture before proof DB creation.** Build once with repository npm run build; use existing createLocalWorkerConfig(profile='legacy-api') in a dedicated capture process, existing isolated DB and production baseline migration command, run real legacy Worker on loopback and invoke the existing test helper sequences identified in §16.C. The ordinary runner deletes its store at exit; capture inside the live process/window, via existing local test-only read helper (read-only DatabaseSync against its own temp path is acceptable for fixture capture ONLY, never for proof assertions). Use actual current full D1 room/players/own submission and authenticated GET context; synthetic secrets never logged, never access hosted DB. In each fresh proof store select those same synthetic fixture UUID/code/host/player IDs/hash as the deterministic minting input of test-only W01 create/join; no UUID reuse within a store and no actual existing legacy conversion. All other scenario rooms get disjoint IDs. Capture an unopened-submission window with two eligible seats, each has legal choice and physical cards; do not copy pre-existing submissions for normal insert proof. For ordinary shared use actual Liu Bei Jijiang window and legal Wei/Shu provider policy as existing test (Jijiang = Shu); for Negation use actual DrawTwo root and eligible holder. Copy exact snapshot fields with PROOF.seed as specified; preserve original pending bytes and actor/roster ordering. Derive server test now from captured window deadline (deadline-1, deadline exactly) without changing pending or actionRevision. Actual current actionRevision function at route L1353–1378 uses status, phase, turn_epoch, projected actor, parsed pending minus deadline/Harvest preview, skill_state_json, ordered player id/hand_json and hero roster when heroes; capture actual route-authorized revision/context for each eligible viewer. In this proof planner, only fixed captured context/choice plus exact frozen dependency set is accepted; compare all current actual row fields/bytes (room status/phase/epoch/turn/pending/skill/causal, player ids/seats/controller/token-match/hero/role/alive/HP/hand/equipment/judgement, actual roster count; optional exact old own submission). F reasserts byte equality inside D1 via fixed per-row EXISTS predicates and count, plus expected S. W07 changes only active submission rows, not these ActionRevision inputs. A fresh W07 replan after definitive prior closure requires those same dependencies/current eligibility still exact, new S and own row read; if not, stop/stale, do not pretend recompute a changed domain revision. Negative case wrong captured actionRevision before allocate, and change of frozen canonical dependencies after allocation with new S -> failed transaction; explicitly distinguish proof boundary from future production route port, which must use actual resolver/actionRevision for arbitrary legal gameplay. No new hero/card logic.

**Fixture-only controlled corrupt-read negative:** R01 equal-P revocation/host-change test uses an expressly named isolated fault fixture (GAME witness with exact registered test attempt, fixed player token or room host mutation, no S/P update, no legitimate receipt or closure claim; discard only that disposable local corruption fixture after comparison) to simulate broken dependency coverage, never a valid protected writer operation or a normal proof result; mark it CORRUPTION_INJECTION and do not reuse that room for success/closure evidence. Prefer fresh separate fixture, no resetting valid proof room revision or weakening constraints. Normal grant-changing proof mutations always update S/P. Missing-control test constructs a deliberately corrupt protocol1 fixture by deleting its uninitialized control before any permits exist in an isolated store (no normal API). Do not create a persistent corruption path in production. The fault fixture deliberately violates the game-effect/receipt invariant, is never passed to normal seal/coverage/retry logic, and is not counted as a successful writer case. These negatives show reader does not trust P alone, not that such writes are supported.

**Exact composable proof read SQL:** prepareReadControl §15 first, plus fixed metadata statements below. Use same code and expected UUID in each, no raw credential in result:
```sql
SELECT id,code,status,host_player_id,test_room FROM rooms
 WHERE code=? AND (? IS NULL OR id=?);
SELECT p.id,p.room_id,p.seat,p.controller_type,p.is_test_player,p.connected_at,
 CASE WHEN p.token_hash=? THEN 1 ELSE 0 END AS token_match
 FROM players p JOIN rooms r ON r.id=p.room_id
 WHERE r.code=? AND (? IS NULL OR r.id=?) ORDER BY p.seat;
SELECT bot_id,status FROM (
 SELECT w.bot_id,w.status,ROW_NUMBER() OVER (
 PARTITION BY w.bot_id ORDER BY w.updated_at DESC,w.created_at DESC,w.decision_id DESC) AS work_rank
 FROM bot_work w JOIN rooms r ON r.id=w.room_id
 WHERE r.code=? AND (? IS NULL OR r.id=?)
) WHERE work_rank=1;
```
Metadata = one actual D1 batch of four statements [control, room, players, runtime], assert all room IDs agree and use empty/missing credential as denial, not a token-match sentinel accidentally equal to another row. For full proof reuse actual existing loadRoomReadSnapshot exactly: fixture-only adapter supplies prepare(sql) by calling real DB.prepare(sql), batch(originalThree) by calling actual DB.batch([...originalThree,prepareReadControl(...),runtimeStatement]), retains control/runtime results for the same request and returns original first three results to existing loader. No separate query or simulated D1. Full = five statements, one actual batch; verify room/players/own active-window rows use existing credential-scope SQL and UUID. This fixture adapter is only for proof (not another production reader); later accepted WP2 can expose composable prepared statements in existing read-snapshot.ts with unchanged legacy three-statement call, no duplicate policy. Use actual resolveRoomStateViewer on minimal token-match sentinel mapped rows or full rows; initial eligible visibilityClass enum 'ordinary_member' or 'seated_test_controller', sorted distinct controlledSeatIds are player IDs; controller-only/auto/invalid selector not optimized. Full snapshot stays request-local; return to fixture HTTP only grant and sanitized assertion counts/hash of synthetic own choice, no raw row/other choice; no cache/wire changes. Expected UUID pinned from request/first metadata and never rebound in retry. On mismatch repeat metadata+full exactly once with original UUID/current grant lookup; denial/missing terminal. For proof fixtures capture SQL statement counts and assert not selecting S/permit/DO. Runtime overlay latest facts selected as above; actual projection/ETag/clock is UX-owned later.

**Recovery and anti-replay precision:** ACK D1 B2 also requires actual protected room exists and protocol=1, no missing/mismatched control; use exact terminal count and no receipt committed_s>coveredS, verify tuple list before coverage, no mutation other than ack/delete. Init B2 exact initial roster: COUNT(*)=1 and EXISTS host id=room.host_player_id, seat=0, controller_type='human', is_test_player=0, pending/turn null; latch transaction includes same exact predicates, not only earlier read. Bootstrap B1 checks UUID/code/host ID collision against actual rows and control; R/P DML exact. Grant path must fail closed if pending DO register callback returns after generation changed/revoked, even if D1 receipt registered. For a legitimate W07 duplicate at helper cutoff preserve prior outer authorized open-check precedence only when outer request really passed before deadline, not bypass on a new late request. Scope4 candidate is defense-in-depth against old operational writer, not a new authorized gameplay/privileged audit feature; if GPP or actual W20 compatibility contradicts it, Architect revises prior to inactive formal schema/activation. No extra routine approval for the narrow conforming proof.

## 17. F1.10.1 — APC-000026 baseline disposition (2026-12-11; binding local-proof correction only)

**Binding baseline decision (resolved historical correction):** [original §17 disposition](https://github.com/dmoneyUK/three-kingdoms/blob/ff12aba16594725c63588199d2fb6b3e47cb90f8/docs/AI_PLAYER_F1_FOUNDATION_CONTRACT.md). Historical DEV SQL-only tail and single formal Production chain remain normative for applicable BASE/ROLLOUT work. Local proof accepted; not a resume instruction. Do not mutate historical metadata or reopen proof.

### 17.1 Source-confirmed classification

- Historical dev 0014_bot_work_queue.sql blob 1f3ed55eefbdc07847451322e5cd3fc5dd0d76da creates scheduler CHECK 0..200. Dev meta/0017_snapshot.json blob d322abdbcba2d28fe7c347aa687f121b56b01bd8 still describes that CHECK. Dev journal blob 7232309c82d73eb76730e3345123a4d7c21158a8 stops idx17 / 0017_confused_marvel_boy.
- Tracked drizzle/0018_bot_room_scheduler_budget.sql blob cb9d2109bd1567ea857fe31619d790cbf1a9d7c2 is an existing historical table rebuild: PRAGMA foreign_keys OFF, create bot_room_scheduler_budget_v2 with CHECK actions_reserved BETWEEN 0 AND 400, copy all six fields from bot_room_scheduler, drop old table, rename new, PRAGMA foreign_keys ON. Same blob present at D99 merge 2bedbc8acbb859cd48eb331800a6110ff1e662ff and production-runtime configuration commit 4dcac09e0e6f88c6f533ddae008a249c37dac355. It is not new F1 DDL.
- Production 0015_production_bot_runtime.sql blob 860fc6b2436823b0b33f49b0d5b48e71df7c64d3 directly creates CHECK 0..400; production journal blob 85a226519bb52f80803c92129df29a9ae94879b8 stops idx15. db/schema.ts blob 43e3a348ffbdbae0b2c975dfc70e3b150a9414a5 and worker/bot-driver.ts L92–93 both use 400.
- Current drizzle.config.ts blob b519e60c4b88679a911b1c2ebbaf5405d9c1a583 out=./drizzle/production; wrangler.jsonc both envs migrations_dir=drizzle/production; tests/local-worker-config.mjs requires it and tests/run-tests.mjs L53–56 applies only it. Main Guide at 41e50319 L48/L53 and ADR-007 L51 define a SINGLE formal production sequence, same for ordinary local/Staging/Production. Historical dev chain is an additional local compatibility specimen in this proof, not a second formal deployment chain. §10 equivalent schema requirement is checked by actual local SQL replay, not fabricated historical metadata.

**Decision:** INCLUDE the existing tracked 0018 SQL exactly once as final **historical dev SQL baseline member** in the isolated disposable DEV proof replay. It is NOT a journal idx18 entry; do not add, synthesize, backdate or claim such an entry. The dev journal remains idx17 and its snapshot remains historical 200. No other unjournaled SQL accepted. Excluding 0018 would test the obsolete 200 CHECK and contradict accepted 400 baseline. Production does NOT replay dev 0018; 400 is already defined by production 0015. This resolves baseline selection, not a declaration that the repository's legacy dev metadata is repaired or all schema parity proven.

### 17.2 Exact proof-runner manifests and gate

At stopped SHA the ordered allowlists are:

**PROD formal baseline, 16 SQL files, all directly named by production journal:**
```text
0000_three_realms_lobby.sql
0001_hero_selection.sql
0002_playable_core.sql
0003_clever_greymalkin.sql
0004_loving_firestar.sql
0005_ancient_lila_cheney.sql
0006_fixed_edwin_jarvis.sql
0007_idle_room_expiry.sql
0008_fixed_scrambler.sql
0009_parallel_loa.sql
0010_salty_cobalt_man.sql
0011_test_hand_presets.sql
0012_shared_negation_windows.sql
0013_fancy_marvel_zombies.sql
0014_lovely_lily_hollister.sql
0015_production_bot_runtime.sql
```

**DEV historical SQL baseline, 19 SQL files (18 journal-named + exactly one documented exception):**
```text
0000_three_realms_lobby.sql
0001_hero_selection.sql
0002_playable_core.sql
0003_clever_greymalkin.sql
0004_loving_firestar.sql
0005_ancient_lila_cheney.sql
0006_fixed_edwin_jarvis.sql
0007_idle_room_expiry.sql
0008_fixed_scrambler.sql
0009_parallel_loa.sql
0010_salty_cobalt_man.sql
0011_test_hand_presets.sql
0012_shared_negation_windows.sql
0013_bot_player_identity.sql
0014_bot_work_queue.sql
0015_bot_demo_rate_limits.sql
0016_ux2_shared_response_window_submissions.sql
0017_confused_marvel_boy.sql
0018_bot_room_scheduler_budget.sql
```

Implementation change limited to already-allowed tests/run-f1-local-proof.mjs and relevant proof test assertions (no shared helper or runner edit). Use git ls-files for top-level *.sql in each source directory, compare exact manifest set and lexical order, exact journal tag prefix/order/idx, check exception blob via git hash-object and tracked bytes, record SHA256 or git blob for EVERY actual copied SQL and both original journal blobs. Reject additional missing/extra/renamed files, altered exception bytes, journal mismatch other than this named exception, or relevant source drift. Copy verbatim by explicit ordered manifest into separate mkdtemp migrations dirs, original filenames unchanged; do not copy nested production SQL into dev, no generated journal or snapshots in temp directories needed for Wrangler SQL replay. Keep repository original meta/SQL untouched. Existing pinned Wrangler 4.129.1 local migration command and other F1.10 runner rules apply; use exact isolated local config with migrations_dir pointing to each temp manifest. Never invoke drizzle-kit generate/migrate, remote D1, or apply dev SQL to formal environment. If actual Wrangler does not apply those exact files or fails table rebuild, STOP; no substitute DDL or editing old SQL.

Expected actual Wrangler D1 SQL migration ledger (query actual local d1_migrations, compare ordered names/count; distinct from Drizzle meta/_journal.json):
- PROD baseline 16 rows in manifest order; after temporary 9999_f1_local_proof.sql exactly 17 rows.
- DEV historical replay baseline 19 rows in manifest order incl existing 0018 once; after temporary candidate exactly 20 rows.
Record actual names/IDs and counts, not assumed PASS. Before candidate on each store verify actual sqlite_master CREATE TABLE bot_room_scheduler and PRAGMA table_info/index_list/foreign_key_list, six fields same semantics, CHECK 0..400 and constraint actual enforcement. Use separate deterministic synthetic room_id rows in actual bound D1: 0,200,201,399,400 accepted; -1,401 rejected with no residual row; verify exact rows and delete only synthetic test rows in disposable baseline before F1 guards are installed. Verify no bot_room_scheduler_budget_v2 leftover, FK/integrity checks supported by actual local runtime, no existing baseline/legacy data changed. DEV schema equality expectation is logical 400, not identical sqlite_master SQL formatting or meta snapshots. Compare all other relevant physical columns, types, defaults, indexes, FKs, actual triggers and F1 behavior as originally required, explicitly identify known historical differences; STOP any unexpected difference or actual failed baseline. A fresh baseline is empty except named synthetic fixtures; no real data copied. Optionally separate isolated historical prefix-through-17 test can document old 200 constraint if no material expansion; not required or a third proof baseline. No claim actual tests run by Architect.

Then continue existing §16.B–G and §16.1 mandatory S01–C01 on both actual stores. Candidate remains temporary 9999_f1_local_proof.sql ONLY, appended once and applied to same persisted store, no new formal migration. S01 evidence now explicitly records authorized dev manifest exception and the 16/19, 17/20 ledger results, constraint proof and source/manifest hashes. No skipping any original required test. APC-000026 is resolved at design level; actual Manager/Agent must verify gate and actual execution, not mark PASS from this note.

### 17.3 Downstream affected design only

Do not reuse name dev 0018_canonical_write_protocol: 0018 already occupied. Under current GPP single formal sequence, FND-BASE-01A future formal artifact scope is production idx16 0016_canonical_write_protocol.sql plus production journal/snapshot and db/schema.ts, subject to actual latest accepted baseline, proof/GPP disposition and separate Owner schema/CD authority. Keep historical dev SQL/meta untouched; use exact accepted candidate on temporary DEV historical replay for equivalence checks (test specimen, not a new formal chain). If GPP explicitly requires formal dev metadata maintenance despite current sole-production policy, reconcile the actual shared policy and design an independently authorized metadata reconciliation before any additional dev append; never invent idx18 journal history or reuse 0018. No authority to fix historical metadata or perform migration in this proof. Affected BASE/ROLLOUT references must use this correction; no other rolling task assumptions altered.

**Current authority:** Manager uses accepted proof and actual phase grant; later material/activation gates remain independent. This historical correction does not grant new authority.


## 18. ADR-007 §16.5 — selected additive operational fence candidate (2026-12-14; design only)
**DESIGN_COMPLETE_CONDITIONAL static DDL; actual local D1/legacy/nested-trigger proof, shared exact SQL consistency and Owner authority outstanding.** [ADR §16](https://github.com/dmoneyUK/three-kingdoms/blob/fae8e2dc2f1c25214c4aadb7fdd0ed6a07a611e8/docs/GPP_READ_WRITE_ARCHITECTURE.md#16-cross-domain-dependency-decoupling-and-interface-disposition--2026-12-14), §13.1, Y §7. At reviewed Main 93b5cd87, journal idx16 and formal 0016 immutable, physical keys db/schema.ts L56–125: Work decision_id PK and (room_id,bot_id,action_revision) UNIQUE; scheduler room_id PK; audit id INTEGER PRIMARY KEY AUTOINCREMENT, (room_id,event_key) UNIQUE nullable key; selector id INTEGER PK. No new table, column, index, resource or protocol. Next formal candidate if journal unchanged: drizzle/production/0017_canonical_operational_fence.sql, matching journal next index and metadata snapshot if required by existing Drizzle convention, no historical DEV entry. Refresh actual journal before writing. Local A05 candidate uses byte-identical definitions as below in isolated DB, not formal migration or hosted ledger acceptance. Apply local only via approved runner; formal publication and automatic Staging/Production migration consequences separately Owner-authorized. BASE-01A not reopened. Applicable protected operations must fail closed on missing/mismatched guard definitions before attempted writes, no raw fallback.
### 18.1 Exact static expansion
Create two views exactly §14.2 (canonical_operational_scope requires sequence0 step0 value4 ok1, active control protocol1 latch1 and room write_protocol1; canonical_related_scope union GAME and scope4). Emit six Work/scheduler triggers exactly §14.2 template with its stated C/I/K predicates (substitute OLD/NEW SQL identifiers, parentheses as template; no runtime generator). Retain canonical R/P/H/N guards, no scope4 permission there. Work/lease actual authorizations stay R 05A1/A2, W1/L1 and CONT-B2 exact GAME consume. Use static plain required statements and same-batch count assertions, no generic scope4. For audit and selector use six literal triggers below instead of §14.2 audit templates. Strict collision guards protect both sides even with recursive_triggers OFF; the original §14.2 same-room duplicate allowance is unsafe for an OR REPLACE attempt under related scope. Need preserve 0004 multi-row log insert semantics without allowing replacement. Selected narrow additive replacement of audit_new_game_events within same migration (historical 0004 file unchanged), described §18.2. This exact nested-trigger compatibility detail is a shared review point; if GPP rejects it or actual D1 proves non-equivalence HOLD migration and dependent A05, do not weaken collision fence.
~~~sql
CREATE TRIGGER canonical_game_audit_insert_guard BEFORE INSERT ON game_audit
WHEN (
 EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id)
 OR EXISTS(SELECT 1 FROM game_audit a JOIN canonical_protected_uuid p ON p.room_uuid=a.room_id
 WHERE a.id=NEW.id OR (a.room_id=NEW.room_id AND NEW.event_key IS NOT NULL AND a.event_key=NEW.event_key))
) AND NOT (
 EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id)
 AND EXISTS(SELECT 1 FROM canonical_related_scope WHERE room_uuid=NEW.room_id)
 AND NOT EXISTS(SELECT 1 FROM game_audit a WHERE a.id=NEW.id OR
 (a.room_id=NEW.room_id AND NEW.event_key IS NOT NULL AND a.event_key=NEW.event_key))
)
BEGIN SELECT RAISE(ABORT,'canonical_audit_insert_blocked'); END;
CREATE TRIGGER canonical_game_audit_update_guard BEFORE UPDATE ON game_audit
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid IN(OLD.room_id,NEW.room_id))
 OR EXISTS(SELECT 1 FROM game_audit a JOIN canonical_protected_uuid p ON p.room_uuid=a.room_id
 WHERE a.id<>OLD.id AND (a.id=NEW.id OR
 (a.room_id=NEW.room_id AND NEW.event_key IS NOT NULL AND a.event_key=NEW.event_key)))
BEGIN SELECT RAISE(ABORT,'canonical_audit_update_blocked'); END;
CREATE TRIGGER canonical_game_audit_delete_guard BEFORE DELETE ON game_audit
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id)
BEGIN SELECT RAISE(ABORT,'canonical_audit_delete_blocked'); END;
CREATE TRIGGER canonical_audit_scope_insert_guard BEFORE INSERT ON audit_scope
WHEN (
 EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.room_id)
 OR EXISTS(SELECT 1 FROM audit_scope s JOIN canonical_protected_uuid p ON p.room_uuid=s.room_id WHERE s.id=NEW.id)
) AND NOT (
 NEW.id=1
 AND EXISTS(SELECT 1 FROM canonical_operational_scope WHERE room_uuid=NEW.room_id)
 AND NOT EXISTS(SELECT 1 FROM audit_scope WHERE id=NEW.id)
)
BEGIN SELECT RAISE(ABORT,'canonical_audit_scope_insert_blocked'); END;
CREATE TRIGGER canonical_audit_scope_update_guard BEFORE UPDATE ON audit_scope
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid IN(OLD.room_id,NEW.room_id))
 OR EXISTS(SELECT 1 FROM audit_scope s JOIN canonical_protected_uuid p ON p.room_uuid=s.room_id WHERE s.id=NEW.id)
BEGIN SELECT RAISE(ABORT,'canonical_audit_scope_update_blocked'); END;
CREATE TRIGGER canonical_audit_scope_delete_guard BEFORE DELETE ON audit_scope
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.room_id)
 AND (OLD.id<>1 OR NOT EXISTS(SELECT 1 FROM canonical_operational_scope WHERE room_uuid=OLD.room_id))
BEGIN SELECT RAISE(ABORT,'canonical_audit_scope_delete_blocked'); END;
~~~
Y §7 rotation is DELETE exact old selector then INSERT new selector, not UPDATE/REPLACE; exact one/two protected scope4s, active latch, original pre-start witness, no rebase, append atomic, protected audit history immutable. Legacy-only operations remain unchanged unless collide with protected victim; legacy selector old to protected only through fixed Y rotation (scope4 new), protected to legacy requires scope4 old delete, no second selector. Raw old selector mutations that do not touch a protected UUID cannot be generally prohibited by row trigger; fleet and privileged path exclusions mandatory before activation. No sqlite_sequence change.
### 18.2 Existing 0004 nested audit trigger compatibility
Actual [0004_loving_firestar.sql @93b5cd87](https://github.com/dmoneyUK/three-kingdoms/blob/93b5cd87b9a8162098a70462ae4f94ec4f614871/drizzle/production/0004_loving_firestar.sql) audit_new_game_events performs INSERT OR IGNORE SELECT over entire log. A strict duplicate guard would abort normal subsequent GAME append; RAISE(IGNORE) inside BEFORE trigger is not a safe substitute for multi-row insert continuation. Keep audit_room_transition untouched; replace ONLY audit_new_game_events via DROP TRIGGER / CREATE TRIGGER in additive candidate. Preserve exact original legacy statement and branch by protected UUID predicate; protected branch filters already-existing event keys and duplicate keys inside same log, keeps first ordinal, null event keys remain distinct as original unique semantics, same computed fields and clock. No external writer or policy change. Exact definition:
~~~sql
DROP TRIGGER audit_new_game_events;
CREATE TRIGGER audit_new_game_events AFTER UPDATE OF log_json ON rooms
WHEN EXISTS(SELECT 1 FROM audit_scope WHERE id=1 AND room_id=NEW.id)
BEGIN
 INSERT OR IGNORE INTO game_audit(room_id,event_key,event_type,actor_name,phase_after,turn_seat_after,acting_player_after,detail_json,created_at)
 SELECT NEW.id,CASE WHEN value LIKE '@event:%' THEN json_extract(substr(value,8),'$.id')
 WHEN value LIKE '@card:%' THEN json_extract(substr(value,7),'$.id')
 WHEN value LIKE '@history:%' THEN json_extract(substr(value,10),'$.id') ELSE 'legacy-'||hex(value) END,
 'game_event',CASE WHEN value LIKE '@card:%' THEN json_extract(substr(value,7),'$.player') ELSE NULL END,
 NEW.phase,NEW.turn_seat,CASE WHEN NEW.phase IN ('response','dying') THEN COALESCE(json_extract(NEW.pending_json,'$.actorId'),json_extract(NEW.pending_json,'$.targetId'))
 ELSE (SELECT id FROM players WHERE room_id=NEW.id AND seat=NEW.turn_seat) END,value,CAST(strftime('%s','now') AS INTEGER)*1000
 FROM json_each(COALESCE(NEW.log_json,'[]'))
 WHERE NOT EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.id);
 INSERT INTO game_audit(room_id,event_key,event_type,actor_name,phase_after,turn_seat_after,acting_player_after,detail_json,created_at)
 SELECT NEW.id,e.event_key,'game_event',
 CASE WHEN e.value LIKE '@card:%' THEN json_extract(substr(e.value,7),'$.player') ELSE NULL END,
 NEW.phase,NEW.turn_seat,CASE WHEN NEW.phase IN ('response','dying') THEN COALESCE(json_extract(NEW.pending_json,'$.actorId'),json_extract(NEW.pending_json,'$.targetId'))
 ELSE (SELECT id FROM players WHERE room_id=NEW.id AND seat=NEW.turn_seat) END,e.value,CAST(strftime('%s','now') AS INTEGER)*1000
 FROM (
  SELECT v.*,ROW_NUMBER() OVER(PARTITION BY v.event_key ORDER BY v.ordinal) AS rn
  FROM (
   SELECT CAST(key AS INTEGER) AS ordinal,value,
    CASE WHEN value LIKE '@event:%' THEN CAST(json_extract(substr(value,8),'$.id') AS TEXT)
    WHEN value LIKE '@card:%' THEN CAST(json_extract(substr(value,7),'$.id') AS TEXT)
    WHEN value LIKE '@history:%' THEN CAST(json_extract(substr(value,10),'$.id') AS TEXT)
    ELSE 'legacy-'||hex(value) END AS event_key
   FROM json_each(COALESCE(NEW.log_json,'[]'))
  ) v
 ) e
 WHERE EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.id)
 AND (e.event_key IS NULL OR (e.rn=1 AND NOT EXISTS(SELECT 1 FROM game_audit a WHERE a.room_id=NEW.id AND a.event_key=e.event_key)))
 ORDER BY e.ordinal;
END;
~~~
Use actual log arrays/canonical string event ID representation; typed canonical writer rejects malformed log as existing contract, no new permissive parser. Preserve protected old event row IDs/content, new events in original order, transition marker and new event once, nullable event-key behavior unchanged. Original OR IGNORE may consume AUTOINCREMENT gaps on skipped duplicates; protected path now avoids those attempts, no reset or guarantee of contiguous IDs, only strictly increasing real IDs and preserved immutable history. Legacy branch keeps original duplicate behavior. Verify actual SQLite/D1 nested conflict-policy and trigger-order/changes() semantics, event type affinity (including numeric keys if actually reachable), new/duplicate/new log order, two same-key values retain first, null, old log unchanged, rollback on wrong scope and nested failure. If source semantics or D1 engine cannot preserve these exact outcomes, HOLD; not authorized to silently omit an event or introduce general audit redesign. 
### 18.3 Material/evidence boundary
Future exact affected files: new formal SQL+journal/metadata snapshot only as required, existing schema capability checker (canonical/permit-store.ts/protocol.ts and exact operational executor check, no change to READ-A or already accepted BASE-only schema predicate), existing concurrency/bot-runtime-integration/privacy-response/four-bot-test-mode/lobby-heroes-wei suites; local-only A05 runner candidate from R §16 fixture plan separately bounded. No code or formal migration publication here. Validate 0016 baseline unchanged then candidate append, actual sqlite_schema normalized definitions and unique keys, 12 original+12 new guards and two added views, one existing nested trigger replacement. Scope4 q0 valid only exact active protected UUID; test no scope/foreign scope/retired/latch0/unknown scope, scope4 cannot write R/P/H/N or revisions; raw protected W/L/audit/selector I/U/D and OR REPLACE both same/foreign key collisions (including raw update unique victim), both recursive trigger settings, preserve legacy operations incl legacy OR IGNORE; fixed W1/L1 paired budget and zero-row/second failure atomic rollback; same-room audit duplicate prefilter and append/legacy exact row multiset, two-room Y rotation and concurrent stale selector loser, no destructive reset, no residual scratch, lost ACK never blindly replay. Protect old Worker raw operations but never assert guard can constrain arbitrary privileged DDL/SQL or global rate/sequence paths. Test both actual local formal baseline and local historical DEV replay with explicit candidate overlay per F1.10.1, no production ledger inference, no full proof rerun. Actual affected 05A1/A2/05B/05C2 and CONT-B2 GAME Work consume need accepted relevant material fence before execution; local A05 guard proof is not formal acceptance. Owner formal grant must explicitly cover automatic Stage/Main CD migration; no direct manual migration. Verify normal exact PR/CI and approved migration/compatibility consequences by responsible Manager/GPP; activation separate §16.4/5; fail closed unsupported fleet, rollback retains schema and protected rows/compatible binary, default admission off/0.
