# ADR-007 v0.7 — Canonical Writer Foundation SQL and recovery contract

> **2026-12-10 20:48 UTC — GPP role/evidence correction:** [Current session handover](GPP_SESSION_HANDOVER.md) controls. Concrete SQL, guard, parameter and per-operation sections introduced in v0.6–v0.8 are draft review inputs only, not approved implementation contracts or GPP task queue. Domain Managers own detailed operation/SQL/implementation design and tests. Earlier SQLite reference-model PASS claims are withdrawn (UNVERIFIED; no verifiable execution record). No WTK Worker D1/DO proof or material release; do not start D102/B5/WP2–6. Approved ADR-007 shared invariants and existing authorizations remain.

**GPP DESIGN CONTRACT / NOT MATERIAL_RELEASE / NOT WRITER_COMPLETE.** Normative SQL appendix to [sole Writer/Projection Matrix](GPP_WRITER_PROJECTION_MATRIX.md) §11. Overrides v0.6 ambiguity only; no new Agent scope. Main game route 6faa91e4, AI e60a6bb3, actual formal migration 0004_loving_firestar, 0007_idle_room_expiry, 0012_shared_negation_windows, 0013_fancy_marvel_zombies, 0015_production_bot_runtime. Main common CI PR11 merged 5bf6c1b3; no game source change. This is GPP's own design, not a request for Manager research. See Cloudflare [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/), [SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/), [SQLite DO storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/). D1 batch is transactional; no BEGIN/COMMIT in Worker statements. Local Worker proof remains mandatory.

## 1. Fixed invariants, executor and binding

Use v0.6 DDL names/constraints, add partial unique index `CREATE UNIQUE INDEX canonical_one_scope ON canonical_tx_step(room_uuid) WHERE step_id=0;`. Step 0 value = 1 GAME, 2 BOOTSTRAP, 3 HEARTBEAT. Sequence 0 reserved for BOOTSTRAP/HEARTBEAT and non-game metadata assertions; permit sequences >=1. Scratch is an ordinary table, NOT magically transaction-local: only private executor can insert it, every batch inserts + removes scope in that same atomic batch, assert no existing scope before each new operation, no generic raw access, no scope visible after batch. If corrupt committed scratch exists, block affected protected room and escalate; never auto-delete in normal request. DB guard protects accidental legacy writers, not arbitrary SQL or compromised privileged database credentials. No absolute claim until static executor reachability and actual raw-bypass tests.

All SQL below uses named parameters as formal notation; implementation maps fixed parameter names to explicit indexed ?NNN or ? placeholders with exact typed bind arrays; never interpolate values, table names selected only from a compile-time enum. One batch per operation, SQL statements independent prepared objects, no JS mid-batch decisions. Values of R/Q/M/D/K = room UUID/sequence/mutation ID/digest/operation kind. Typed registry computes immutable exact plan, expected S, next owner and old-zone fences before entry. Bind digest over operation+normalized immutable input+fence+principal ID+mutation ID, not token; cap string lengths. No returned raw intent, hashes, private SQL or receipts to browser. S increment for every protected canonical effect (including P-only candidates until explicitly narrowed), P increment for every PD dependency including unknown conservative; real O-only heartbeat leaves S/P unchanged. Counter at MAX_SAFE fails before physical effects (CHECK rollback also required). No silent equal-value game UPDATE that touches activity. Legacy unchanged.

Reusable batch notation below expands to literal statements:
```sql
-- A(n,k) immediately after mandatory DML; n fixed unique step >=1, k exact expected row count.
INSERT INTO canonical_tx_step(room_uuid,sequence,step_id,value,ok)
VALUES(:R,:Q,:n,changes(),CASE WHEN changes()=:k THEN 1 ELSE 0 END);
-- B(n,boolean SQL predicate) for read assertions, not dynamic user SQL
INSERT INTO canonical_tx_step(room_uuid,sequence,step_id,value,ok)
VALUES(:R,:Q,:n,0,CASE WHEN (/* fixed predicate */) THEN 1 ELSE 0 END);
-- end every batch with scoped cleanup
DELETE FROM canonical_tx_step WHERE room_uuid=:R AND sequence=:Q;
```
A and B are code-generation notation for static registry, not SQL UDFs. No OR IGNORE/REPLACE in assertion DML; first/late constraint failure aborts whole D1 batch. Do not check row counts in JS after commit as replacement. Before effect scope, assert no previous step0 via uniqueness. Meta batches use Q=0, positive step IDs only (never create scope); cleanup only own Q. Same-value metadata matched row is acceptable, game changes require actual semantic delta. Capture changes() before any intervening DML; audit marker consumes explicit stored winning witness. Validate actual SQLite trigger and FK behavior, not just fake D1. Existing audit trigger writes game_audit and activity trigger nested UPDATE rooms must execute while GAME scope valid.

## 2. Register / receipt read

DO serializes new sequence allocation/registration/closure and does not reuse sequence after any uncertain result. Initial DO storage state created only for proven newly created protected lobby with control high=floor=ack=0, no previous allocation; require new bootstrap receipt/creation path, never initialize from empty state on existing playing room. Use durable initialization marker on first create (see §6). Primary D1 read exact receipt + control, no stale replica or cached result. Replay of exact registered tuple returns same grant; committed/no_effect/sealed returns terminal receipt, not grant; q<=acked returns RETIRED_UNKNOWN (not proof of physical effect), mismatching tuple blocks. No auto allocate new q for same unresolved command.

New register transaction:
```sql
INSERT INTO canonical_write_permit(room_uuid,sequence,mutation_id,intent_digest,operation_kind,state)
SELECT room_uuid,:Q,:M,:D,:K,'registered' FROM canonical_room_control
WHERE room_uuid=:R AND protocol=1 AND lifecycle='active'
  AND reserved_high=:Q-1 AND :Q>sealed_through AND :Q-acked_through<=32
  AND EXISTS(SELECT 1 FROM rooms WHERE id=:R AND write_protocol=1);
-- A(1,1)
UPDATE canonical_room_control SET reserved_high=:Q
WHERE room_uuid=:R AND protocol=1 AND lifecycle='active'
  AND reserved_high=:Q-1 AND :Q>sealed_through AND :Q-acked_through<=32;
-- A(2,1), cleanup
SELECT * FROM canonical_write_permit WHERE room_uuid=:R AND sequence=:Q;
```
No INSERT OR IGNORE on register. On duplicate/error/ambiguous ACK re-read exact tuple/control, never infer no commit. Sequence collision or mutation ID collision with other tuple -> blocked. Metadata assert uses Q=0 in implementation to separate scratch from effect; bind allocated q in permit DML; call cleanup with scratch q=0. Register is not game authority by itself. Commit may fail due stale S, current auth, lease or phase, then seal/cancel before replan.

## 3. Commit and no_effect

Game batch begins:
```sql
INSERT INTO canonical_tx_step VALUES(:R,:Q,0,1,CASE WHEN EXISTS(
 SELECT 1 FROM canonical_room_control c
 JOIN canonical_write_permit p ON p.room_uuid=c.room_uuid
 JOIN rooms r ON r.id=c.room_uuid
 WHERE c.room_uuid=:R AND c.protocol=1 AND c.lifecycle='active' AND r.write_protocol=1
 AND p.sequence=:Q AND p.mutation_id=:M AND p.intent_digest=:D AND p.operation_kind=:K
 AND p.state='registered' AND :Q>c.sealed_through AND :Q<=c.reserved_high
 AND c.scheduling_revision=:expectedS
 AND r.status=:oldStatus AND r.phase IS :oldPhase
 AND r.turn_epoch=:oldEpoch AND r.pending_json IS :oldPending
 AND (/* fixed operation-specific current principal+domain predicate */)
) THEN 1 ELSE 0 END);
```
Principal predicates: member EXISTS players id+room_id+token_hash, exact acting seat/role, test/controller grant as original rule; host operation additionally r.host_player_id=actor. Never trust pre-read token. Bot EXISTS genuine bot player (controller_type='bot',is_test_player=0) plus exact live bot_work decisionId/actor/actionRevision/status='claimed'/lease_token/attempt/lease_until>now and bot_room_scheduler current lease, exact ActionRevision checks retained. Server principal is internal DO-issued exact permit + immutable typed checkpoint/window/claim ID/current S/current parsed obligation and applicable existing settlement lease predicates; no fake bot_work or new duplicate generic server lease for short serialized transition. This clarifies v0.6 server lease: only actual domain lease where one exists; registered permit is revocable execution authority, no trust in bare DO generation. Admission principal for W01 join has no prior member: exact current room UUID, lobby, not test, capacity, unique seat and fresh server-generated player ID/token hash, not general unauthenticated authority. W01 create separate below. Never expose server principals externally. Clock for legal deadline sampled server-side at commit preparation; preserve existing strict submission-before/inclusive settlement rules; add explicit boundary tests, do not let client supply timestamp.

Each registry group executes exact effects with A(n,N) per mandatory DML, old fields CAS in each relevant statement. Room claim/finalize and nested triggers share GAME scope; same player multiple effects consolidated, exact actual row count N. Stage transition must persist next owner/physical held proof before completing batch. Example revision+receipt (mask fixed by op; initial S=1 for actual canonical effect):
```sql
UPDATE canonical_room_control
SET scheduling_revision=scheduling_revision+1,projection_revision=projection_revision+:dp
WHERE room_uuid=:R AND protocol=1 AND lifecycle='active' AND scheduling_revision=:expectedS
 AND :Q>sealed_through AND scheduling_revision<9007199254740991
 AND :dp IN(0,1) AND projection_revision<=9007199254740991-:dp;
-- A(90,1)
UPDATE canonical_write_permit SET state='committed',effect_id=:effectId,
 committed_s=(SELECT scheduling_revision FROM canonical_room_control WHERE room_uuid=:R),
 committed_p=(SELECT projection_revision FROM canonical_room_control WHERE room_uuid=:R)
WHERE room_uuid=:R AND sequence=:Q AND mutation_id=:M AND intent_digest=:D
 AND operation_kind=:K AND state='registered';
-- A(91,1), cleanup, SELECT exact receipt
```
No room writes after receipt transition; scope then invalid. No_effect standalone verified cancellation or explicit legal identical/conflict/closed branch: do not create GAME scope; B asserts registered tuple/control/current S and exact reason predicate, including auth where applicable; UPDATE same permit SET state='no_effect',reason=:reason,committed_s=current S,committed_p=current P WHERE exact tuple registered and above floor; A(1,1), cleanup, read. Auth failure itself must return existing 403/404 without private receipt; an internal cancellation may close revoked permit but cannot declare game result. Unknown network result => receipt/seal, never no_effect inferred from error. Retired ACK => no replay, fresh authorized GET + explicit ambiguous outcome; no promise of indefinitely replayable old response body.

W07 exception within GAME batch: current window/eligibility/auth check, guarded INSERT OR IGNORE into **fixed** table with exact current window, cutoff and player. Immediately capture:
```sql
INSERT INTO canonical_tx_step VALUES(:R,:Q,10,changes(),CASE WHEN changes() IN(0,1) THEN 1 ELSE 0 END);
```
For 1 use revision update above with added step10.value=1, A expected = stored step10.value (read in same assertion); for 0 no revision DML match. One terminal receipt UPDATE chooses committed/effect or no_effect/reason from step10.value; for zero require exact identical/conflict/closed precedence and row identity, else abort (wrong unique conflict not silently accepted). Existing response table PK differs: Negation (window_id,player_id) must also verify row room_id; shared PK includes room_id. No row deletion if losing settlement CAS. W08 fence snapshot includes all active submission rows and same S; exact winner priority and frozen choice, old hand and claim/lease, mandatory P/R/retired N counts. No stale winner or physical replay. Existing stop audit marker uses changes()=1; replace with explicit A step for winning R1 then plain INSERT exact unique audit witness A1, not marker-only grant. Already-terminal separate reconciliation no stop marker. No game rule changes.

## 4. Seal and acknowledgement SQL (bounded contiguous prefix)

DO serializes revocation with allocation; choose old floor F and T<=allocatedHigh, exact known tuples for each F+1..T, all resolved or explicitly revoked. Existing permit receipt unknown may still commit before seal: D1 order decides. No floor movement on incomplete map. At most 32 tuples; no external/JS decisions inside batch. Use meta scratch q=0, steps numbered unique. First B checks control active protocol1, sealed_through=F, acked<=F, T>=F, T-acked<=32, no invalid current control. A seal request replay with floor>=T reads retained receipts and ack watermark, not new mutation. Partial overlap (F<currentFloor<T) rebuild exact remaining range from durable map after read, no reuse/skip. For each ordered tuple q (q>F, q<=T), fixed statements:
```sql
INSERT INTO canonical_write_permit(room_uuid,sequence,mutation_id,intent_digest,operation_kind,state)
SELECT room_uuid,:q,:m,:d,:k,'sealed_uncommitted' FROM canonical_room_control c
WHERE c.room_uuid=:R AND c.protocol=1 AND c.lifecycle='active'
 AND c.sealed_through=:F AND c.reserved_high=:q-1 AND :q-c.acked_through<=32
 AND NOT EXISTS(SELECT 1 FROM canonical_write_permit p WHERE p.room_uuid=:R AND p.sequence=:q);
-- B exact row exists with all tuple fields and state one of allowed four; missing <=high is corruption.
UPDATE canonical_room_control SET reserved_high=CASE WHEN reserved_high<:q THEN :q ELSE reserved_high END
WHERE room_uuid=:R AND sealed_through=:F AND reserved_high>=:q-1 AND :q-acked_through<=32;
-- A(...,1)
UPDATE canonical_write_permit SET state='sealed_uncommitted'
WHERE room_uuid=:R AND sequence=:q AND mutation_id=:m AND intent_digest=:d
 AND operation_kind=:k AND state='registered';
-- B exact tuple state in ('committed','no_effect','sealed_uncommitted'); cannot alter terminal states.
```
Final B requires COUNT(*)=T-F in interval, all terminal, high>=T, exact tuple validations done. Then UPDATE control sealed_through=T WHERE room_uuid=R AND sealed_through=F AND reserved_high>=T AND T-acked_through<=32; A1. Read complete ordered receipt range and control S/P in same batch, cleanup. Commit before seal retained; seal before commit/late register blocks. If ACK lost repeat read exact known interval; if pruned, return retired watermark, never create again. Seal does not update S/P and does not imply scheduler coverage.

Separate DO watermarks: allocatedHigh, **coveredThrough** (durably processed exact contiguous receipts), **confirmedAckThrough** (D1 ack readback). Bound allocatedHigh-confirmedAckThrough<=32, also D1 high-ack<=32. Do not drop pending tuple map until D1 confirmed ack. After primary coherent snapshot, classify obligation; persist generation+coveredS+coveredThrough+next valid alarm OR proven wait/terminal+exact receipt identities in one durable DO transition. D1 ack only from that same room DO private path (not user RPC), exact durable proof and generation checked in DO; D1 cannot independently observe DO storage. Ack target A, old a; if A<=a replay current watermark; if a<A, D1 batch B:
```sql
SELECT 1 FROM canonical_room_control c WHERE c.room_uuid=:R AND c.protocol=1
 AND c.acked_through=:a AND :a<:A AND :A<=c.sealed_through
 AND :coveredS<=c.scheduling_revision
 AND (SELECT count(*) FROM canonical_write_permit p WHERE p.room_uuid=:R
      AND p.sequence>:a AND p.sequence<=:A AND p.state IN('committed','no_effect','sealed_uncommitted'))=:A-:a
 AND NOT EXISTS(SELECT 1 FROM canonical_write_permit p WHERE p.room_uuid=:R
      AND p.sequence>:a AND p.sequence<=:A AND p.committed_s>:coveredS);
```
Then UPDATE control acked_through=A WHERE exact a and A<=floor; A1; DELETE permit WHERE room_uuid=R AND sequence>a AND sequence<=A AND state terminal; A(A-a); cleanup; SELECT control. If D1 ack exceeds durable coveredThrough on readback -> blocked corruption, no capacity. Advance confirmedAckThrough and discard map only after exact readback; lost ack retry. D1 control retained for existing room, receipt detail bounded. No global sweep or time-only tombstone GC. Finished room retains control for reads; scheduler terminal distinct from control retired. No protected room physical delete in initial release, so one minimal control per room, no new unbounded per-effect rows. Any future room deletion policy must separately retain UUID exclusion proof and approved retention budget; cannot use cleanup authority from this contract.

## 5. Exact database fence contract

Use views for compile-time SQL predicates (views have no client exposure):
```sql
CREATE VIEW canonical_protected_uuid AS
 SELECT id AS room_uuid FROM rooms WHERE write_protocol=1
 UNION SELECT room_uuid FROM canonical_room_control;
CREATE VIEW canonical_game_scope AS
 SELECT x.room_uuid,x.sequence FROM canonical_tx_step x
 JOIN canonical_room_control c ON c.room_uuid=x.room_uuid
 JOIN canonical_write_permit p ON p.room_uuid=x.room_uuid AND p.sequence=x.sequence
 WHERE x.step_id=0 AND x.value=1 AND x.ok=1 AND c.protocol=1 AND c.lifecycle='active'
 AND p.state='registered' AND x.sequence>c.sealed_through AND x.sequence<=c.reserved_high;
CREATE VIEW canonical_bootstrap_scope AS
 SELECT x.room_uuid FROM canonical_tx_step x JOIN canonical_room_control c ON c.room_uuid=x.room_uuid
 WHERE x.step_id=0 AND x.sequence=0 AND x.value=2 AND x.ok=1
 AND c.protocol=1 AND c.lifecycle='bootstrap' AND c.reserved_high=0 AND c.sealed_through=0 AND c.acked_through=0;
CREATE VIEW canonical_heartbeat_scope AS
 SELECT x.room_uuid FROM canonical_tx_step x JOIN canonical_room_control c ON c.room_uuid=x.room_uuid
 WHERE x.step_id=0 AND x.sequence=0 AND x.value=3 AND x.ok=1 AND c.protocol=1 AND c.lifecycle='active'
 AND EXISTS(SELECT 1 FROM rooms r WHERE r.id=x.room_uuid AND r.write_protocol=1);
```
Representative literal triggers (every omitted table variant is specified by deterministic expansion below):
```sql
CREATE TRIGGER canonical_room_update_guard BEFORE UPDATE ON rooms
WHEN (OLD.write_protocol=1 OR NEW.write_protocol=1 OR EXISTS(
 SELECT 1 FROM canonical_protected_uuid WHERE room_uuid IN(OLD.id,NEW.id)))
 AND (OLD.id IS NOT NEW.id OR OLD.code IS NOT NEW.code OR OLD.write_protocol IS NOT NEW.write_protocol
 OR NOT EXISTS(SELECT 1 FROM canonical_game_scope WHERE room_uuid=OLD.id))
BEGIN SELECT RAISE(ABORT,'canonical_room_write_blocked'); END;
CREATE TRIGGER canonical_room_delete_guard BEFORE DELETE ON rooms
WHEN EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=OLD.id)
BEGIN SELECT RAISE(ABORT,'canonical_room_delete_blocked'); END;
CREATE TRIGGER canonical_room_insert_guard BEFORE INSERT ON rooms
WHEN (NEW.write_protocol=1 OR EXISTS(SELECT 1 FROM canonical_protected_uuid WHERE room_uuid=NEW.id)
 OR EXISTS(SELECT 1 FROM rooms r JOIN canonical_protected_uuid p ON p.room_uuid=r.id
           WHERE r.id=NEW.id OR r.code=NEW.code))
 AND NOT (NEW.write_protocol=1 AND EXISTS(SELECT 1 FROM canonical_bootstrap_scope WHERE room_uuid=NEW.id)
 AND NOT EXISTS(SELECT 1 FROM rooms r WHERE r.id=NEW.id OR r.code=NEW.code))
BEGIN SELECT RAISE(ABORT,'canonical_room_insert_blocked'); END;
```
Player INSERT: trigger when NEW.room_id protected OR existing collision row protected (id, (room_id,seat), nonnull(room_id,controller_request_id)); require NEW.room_id scope GAME or BOOTSTRAP and no existing conflict on any unique key when protected is involved. Use explicit insert, not REPLACE. Player UPDATE: protected if OLD or NEW room_id protected; immutable id/room_id; reject conflicting protected other row on seat/controller_request_id; require GAME scope OR heartbeat scope and exact equality using IS for every other column: id,room_id,name,token_hash,seat,role,ready,hero,hp,max_hp,hero_options_json,hand_json,judgement_json,equipment_json,alive,is_test_player,controller_type,controller_request_id; connected_at may only increase. Future column additions must update this allowlist in same migration; schema inventory test rejects uncovered column. Heartbeat actual SQL UPDATE players SET connected_at=:now WHERE room_id=:R AND token_hash=:hash AND connected_at<:now-60000; scope insert requires current authenticated membership; actual count 0..N (N authorized players from coherent snapshot or count same batch); no game S/P. Old raw heartbeat blocked for protected; legacy unaffected. Player DELETE requires GAME scope, exact room, no cross-room FK child; cascaded shared submissions only same room; row-count assertions for affected submission set before/after. No room deletion allowed. For player UPDATE conflict with protected row via UPDATE OR REPLACE guard old/new + actual unique conflict; direct protected legacy caller cannot supply scope.

Negation/shared INSERT: protected if NEW.room_id or player actual room protected or existing PK collision protected. For Negation collision check (window_id,player_id) even if NEW.room_id differs; shared (room_id,window_id,player_id). Require GAME scope for NEW.room_id, current matching player.room_id, no cross-room conflict, existing row same room allowed only actual duplicate INSERT OR IGNORE semantics W07. No REPLACE in registry, negative raw REPLACE test. UPDATE for protected rows requires GAME scope and immutable room_id/window_id/player_id; reject any cross-room collision; initial registry uses no mutable submission updates unless exact approved op. DELETE requires GAME scope for OLD.room_id (or actual protected player room), including legitimate shared FK cascade; Negation has no FK, explicit owned deletion. For old/NEW mismatch where either is protected, reject not silently rewrite. Trigger SQL generation must produce one BEFORE INSERT/UPDATE/DELETE per table using literal expanded predicate; no regex SQL rewrites. Guard never depends on recursive_triggers setting for REPLACE collision rejection. All ordinary legacy operations without protected collision unchanged. Existing 0007 nested activity UPDATE executes under GAME scope; no separate exemption. 0004 audit trigger inserts game_audit under same batch and rolls back on later assertion. Stop marker cannot serve as scheduler proof without canonical receipt. Other operational audit/work/lease/rate-only writes retain existing access policy and typed own CAS, no raw canonical authority; any proven game-affecting dependency must be converted. Explicit proof of no active dormant maintenance/test capability bypass mandatory. Protect control/permit transitions via sole private typed API and exact predicates; no legacy code knows them, no user SQL. Future generalized security against arbitrary DB privilege outside scope.

Important: trigger table templates above fix predicates but still require literal expanded generated SQL and exact formal schema tests before activation. No claim complete migration SQL or registry yet. D1 provider docs establish transactional batch, not actual trigger acceptance. Previous reference-model test claim withdrawn (UNVERIFIED; no verifiable run record). Actual local Worker D1 and migration/fixture verification by authorized Agent remains required.

## 6. Bootstrap / durable Alarm / rollout

Current sole actual create at route L10513–10525 uses server UUID+player ID, 24-byte random token, room+host D1 batch, lobby no autonomous action. No active autonomous create path found in pinned route. Initial protected create only this proven no-obligation lobby; postpone any hypothetical autonomous bootstrap (not needed now). No legacy->protected conversion. Atomic batch: INSERT control bootstrap all counters0; A1; insert scope Q0 value2 requiring control bootstrap and no existing rooms id/code; INSERT rooms explicit write_protocol1 + exact host binding/lobby; A1; INSERT host same UUID/current generated token hash; A1; UPDATE control lifecycle active S=P=1 WHERE exact bootstrap; A1; cleanup; SELECT room+control+host grant. Scope invalidated at activation. Unique code collision rolls back whole batch, no orphan. Retry exact same generated room UUID/token within same server request only after authoritative no-effect proof; lost response read by UUID+host/token hash, return fresh authorized projection. Fresh HTTP create/join has existing explicit user-request semantics, not same logical mutation; no automatic HTTP retry or claim of exactly-once across new requests. Protected join uses admission principal in §3 with server-generated player UUID/token; lost ACK same request read exact player+credential and current grant, not another seat. Future cross-request create/join idempotency would require explicit client admission identity/credential recovery and bounded retention; not authorized or silently added here.

DO init for protected no-obligation lobby: initialize durable state before allowing first permit (prearm a recovery Alarm with durable room identity/init marker, no external D1 inside storage transaction). Need distinguish virgin DO from erased one: persist control field `scheduler_initialized INTEGER NOT NULL DEFAULT 0 CHECK(... IN(0,1))` as monotonic latch. On first allocation, private DO creates durable initial state+alarm, confirms storage, then CAS control initialized0->1 at high=floor=ack=0, readback, only then allocate/register. If DO state missing and latch=1, block; if latch=0 but high/floor/ack nonzero, block. A crash before latch with empty DO can safely reinitialize only because no permit ever granted; a crash after latch reloads state or blocks. New room creation control active S/P1 no obligation; no alarm required until first permit init. Existing BotProgressAlarm namespace/identity preserved, DO schema version migration explicit; never wipe D100/D101 state. Any existing incompatible state blocks protected admission. This latch supersedes v0.6 assumed creation proof.

Atomic DO transition: for SQLite-backed DO use storage transaction APIs with state+Alarm in same durable commit where supported; verify actual binding capability, or atomic write coalescing with no intervening await and confirm before grant. If unavailable, durable order alarm first then persist state, only after both acknowledged grant; serialized handler ensures alarm sees persisted generation or harmless rechecks. For coverage use same atomic state+next alarm transition; do not delete alarm before persisting definitive wait/terminal with no unresolved intents; generation CAS after awaited external calls, never trust stale in-memory state. Queue at-least-once duplicate tickets read current UUID/generation/obligation/S, ACK only after durable next obligation/verified wait/terminal or duplicate older ticket proven covered; unknown/failure follows existing retry policy. No new indefinite polling or alarm overwrite; retry initial+1/2/5s, persistent fault keeps explicit blocked/failed record and exact pending intent, no healthy idle/no new grants. Actual platform retries not substitute for our durable evidence. All-mode server lease/obligation classifier contract §10.5; full operation registry still needed.

Activation: schema and protocol-aware binary first, protected admission disabled; real tests confirm every old writer cannot mutate protected rows, old reader fleet/version excluded, existing legacy still behaves identical, Queue/DO compatible and old requests either completed or fenced. Only new rooms activate after GPP release and product compatibility, no mixed writer on same protected UUID. Compatible rollback disables new protected create, serves existing protected with last compatible version; old binary rollback forbidden. No resource changes, remote migrations or live game. Formal dev journal append idx18 and production idx16 only if actual tails unchanged; generate both independently, include latch, protocol, indexes/views/triggers and actual schema parity, no historical file rewrite.

## 7. Fixed acceptance matrix (before FND release/activation)

| Group | Deterministic tests required |
|---|---|
| D1 atomic | first CAS0; last required P0; N-1 of N; old-zone mismatch; CHECK integer overflow; FK cascade; audit/0007 nested trigger rollback; actual changes() semantics; scratch empty after success/fail; stale scratch fails; explicit no_effect no S/P; 0/1 W07; two different seats same old S, replan only after sealed no-effect; W08 losing CAS cannot delete. |
| Raw guard | protected room/player/submission I/U/D, OR IGNORE and OR REPLACE, room code/UUID collision from legacy, player PK/seat/controller-request collisions, Negation cross-room PK, shared FK cross-room, raw heartbeat rejected, scoped heartbeat only connected_at, nested audit/activity, no downgrade/physical delete, unknown protected control fails; all corresponding legacy legal fixtures unaffected. |
| DO + D1 | allocation/Alarm crash before/after persistence; init latch lost ACK and missing state; register ACK loss; out-of-order gap; seal known gap; unknown gap block; commit-before-seal and seal-before-commit; duplicate terminal and retired_unknown; ACK loss and stale generation; cap32 across advanced floor; D1 ack mismatch; terminal read/proof; Queue ACK after next owner durable only. |
| Admission | code collision rollback, no orphan control/host/scope, same in-process create/join replay no duplicate, new explicit request legacy semantics, no auto retry after ambiguity, wrong token no private read; test roster and actual join capacity. |
| Fleet | old writer/raw SQL rejection, schema compatibility both journals, local migration fresh and existing legacy, old reader/version negative, disable new admission while preserving protected room, no downgrade/rollback to incompatible binary. |
| Domain conversion | W01–21 per-op registry exact counts and nested passed-write closure; F01–07 legal fixtures + card conservation; D100/D101 regression; all legacy entrypoints delegate same operation; full local four-mode server progress, true human wait and privacy; UX read/304 independent auth and clock tests per §10.6. |

**Still not released:** FND-A/B local implementation/actual D1/DO tests require explicit bounded release after GPP finishes literal trigger expansion, exact per-operation registry and source re-anchor, and Manager confirms dependency safety. FND-C and scheduler/UX activation remain later dependency-gated. No extra authorization, no duplicate Manager inventory, no game code/migration/workflow changes in this design.