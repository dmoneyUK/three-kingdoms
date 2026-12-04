# Smart Bot Player — Current Handover

Branch: `feature/smart-bot-player`
Design authority: **AIP-D84** (`1489ee3b56719a68c08633de6c2b43d73c0eaf06`)
Current unit: **AIP-HERO-FASTPATH-01 — APPROVED; initial source + Handover submission ready, exact-SHA CI/Staging pending**.

## Implementation checkpoint

Base SHA: `a642debbaa3651c5dd2785adc494deb439534f5d`. This is the complete D84 source + Handover initial submission. Authenticated human Hero choice and the leased Bot fast path now share one canonical Hero CAS. Bot Hero dispatch no longer nests internal `bot_step`/`choose_hero` requests; independent room/player reads are batched, and Lease/CAS/revision/role/lifecycle fences remain. Playing/card dispatch is unchanged. A narrow Hero-roster revision prevents a consumed final-choice key from blocking interrupted initial-deal recovery. The visible Hero refresh uses the existing Gateway at 1s; hidden refresh and stale-response backoff are unchanged.

Sanitized timing now covers room start/human commit, prior commit → Bot work eligibility, durable delay, alarm/Queue, claim, D1 counts at dispatch start/end, direct Hero lease/read/decision/CAS, Work consumption, successor scheduling, begin-match and DO completion. Hosted summaries require the exact smoke-room UUID and all four complete traces; no private hand/role/token data is collected.

## Focused evidence

- Latest focused mixed normal-mode Worker/D1/DO/Queue run, room `fd94bffa-41b3-4906-8314-4138d02abead` (1 P02 test passed): three real Bots and one authenticated human; invalid/concurrent human choices rejected safely; host used the real API and the human was not auto-selected. Test-controlled human eligibility-to-submit was 190ms (not phone or think-time latency). Bot work create → canonical Hero commit: `1029/1027/1026ms`; p50/p95/p99/max `1027/1029/1029/1029ms`. After human/Bot commit, next Bot work eligibility was `10/6/4ms`.
- That run's actual per-stage wall ms (Worker/D1/Queue, not CPU; three Bot choices unless noted): intentional delay `1000/1000/1000`; alarm lateness `3/3` (two measured); Queue wait `2/2/2`; Queue send `2/4/3`; claim `1/3/2`; dispatch `8/8/16`; lease renewal `2/4/3`; batched route reads `1/2/1`; policy choice `0/0/0`; canonical CAS `2/3/2`; work consumed `2/1/1`; successor scheduling `1/2` (two handoffs); DO completion `2/3/1`; final begin-match `5ms`. Every trace was complete and room-filtered; sub-stage values overlap enclosing dispatch and must not be added together.
- At Bot dispatch start/end, ordinary Bot choices used `7 → 10` D1 API roundtrips (`1 read/6 writes → 1 read/9 writes`, `8 → 13` statements); final choice used `7 → 13` (`1/6 → 3/10`, `8 → 21`). Successor scheduling brought the observed path to 15 roundtrips. Historical D83 pre-fastpath counts at dispatch completion were ordinary `24` (`16 reads/8 writes`, 25 statements) and final `27` (`18/9`, 33): 14 fewer roundtrips and 15 fewer read roundtrips per selection. Local wall time is not Cloudflare CPU evidence.
- Final-code fixed four-Bot normal-paced local runs, exact-room reports: `b3c17401-6d7e-4cba-a381-05091bba070f` Hero p50/p95/p99/max `1026/1041/1041/1041ms`, start-response → Playing `4414ms`; `529f9e7e-ba62-4fb9-931f-ac696a265657` Hero `1021/1028/1028/1028ms`, start-response → Playing `4370ms`. Both used four genuine sequential Bot choices, showed 15 revisions/handoff/successor, recorded all required timing stages without incomplete records, and closed with zero pending/claimed work and no active lease.
- Focused tests: latest P02 mixed normal-paced run passed; 8 Hero/mixed/concurrency/late-writer integration cases passed; C07 (4 epochs/15 revisions), R14 and R16 passed; 28 timing/diagnostics/workflow/UX3 tests passed; D80 L01–L15 lifecycle model suite passed. Two final-code fixed four-Bot normal-paced local runs passed. Local Worker builds passed. Targeted ESLint: 0 errors, 5 existing `app/page.tsx` hook warnings; `git diff --check` passed.

## Delivery gate / resume point

AUTO-9 initial material submission: this complete source + Handover commit (**1/1**); evidence-driven CI repairs **0/4** (four available). D83 Staging baseline remains four Hero choices P50/P95 `5186/5486ms`; compare only against the exact-room D84 Staging trace. Next: commit/push this reviewed diff, verify exact-SHA lint/build/Fast/API/Browser/isolated Staging jobs and Production `SKIPPED`, then capture actual Staging timing and closure evidence. Keep Production unchanged; stop at PENDING_REVIEW, not self-acceptance.
