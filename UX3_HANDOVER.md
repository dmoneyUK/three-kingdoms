# UX3 Coding Agent Handover

## UX3-FIX-POSTMERGE-01 T4–T5 — implementation, CI, and Shared Staging deployment complete

### T5 result

- **Design:** D22.63. Main baseline `2bedbc8acbb859cd48eb331800a6110ff1e662ff` is an ancestor of the UX3 batch.
- **Final source:** `fb80ab0eefbdede7a5d5a9196f23f21bd45de572`, pushed to `ux3`. T5 source is `59c940308aaabb75d27ec825027cc87cff91fdd2`; CI corrections are `6b681275`, `24c2b644`, and `fb80ab0e`. T4 commits remain preserved.
- **Root cause:** a valid historical Judgement selected for history could be promoted as live H4 after a later same-turn public event. The live owner path did not prove freshness against the presented public event frontier/active cursor. Competing H4 owners with different event IDs could also be visible together.
- **Correction:** added a fail-closed live Judgement selector driven by presented ordered public events and the exact active cursor; history lookup remains unchanged. Live H4 arbitration suppresses duplicate announcements without changing card display or hold. The real Inspector miniature now uses the shared T4 CardFace sizing/name layout.
- **Regression coverage:** public event frontier/order/privacy unit cases; a real API sequence for Stauchness Judgement → Equipment → Draw; and a real Browser gameplay sequence for Judgement → Equipment → Attack/Dodge, including duplicate/stale-H4 checks. No protocol, rules, or event ordering changed.

### Evidence-driven CI corrections

- Run `48052923145` exposed one superseded T4 fixed-pixel assertion, Browser rounding/color serialization expectations, and a mismatch with the actual 9♦ Judgement copy. R1/R2 updated only those assertions to match the shared proportional CSS and observed rendered values.
- Run `48054652489` exposed an invalid repeated-Attack fixture, an Inspector-only CSS override that broke the shared miniature name layout, and a legacy minimum-glyph check incompatible with proportional miniature sizing. R3 uses Zhang Fei's existing repeat-Attack rule, removes the conflicting Inspector name override, and checks glyph dimensions proportionally.
- Focused local validation passed: 82/82 projection/presentation tests; 17/17 Judgement API tests; 15/15 Inspector/model regressions; production build, Browser-spec syntax/lint, PostCSS parse, and `git diff --check`. Browser was not run locally.

### Exact-SHA CI and deployment

- **Exact-SHA CI:** run [48056747362](https://github.com/dmoneyUK/three-kingdoms/actions/runs/48056747362), Staging CI #20, checked out `fb80ab0e`; completed **success**. All five jobs passed: config/release safety, lint/build/fast tests, local Browser Smoke, API/Bot Runtime, and Publish/verify Shared Staging.
- **Shared Staging:** D17 publish job succeeded for source SHA `fb80ab0e`, tag `wtk-staging-48056747362-1-fb80ab0eefbdede7a5d5a9196f23f21bd45de572`. Worker Version `9cdf40ae-5227-45e7-b4ae-868a19932269` has **100% traffic**. Staging health passed and final version readback matched. Canonical D1 migration prefix was verified at 16/16; no migration was needed.
- No active-room query, hosted game smoke, room cleanup, direct Cloudflare command, or Production operation was performed. The release job uploaded sanitized deployment evidence.
- **Acceptance:** Manager review and Owner iPhone verification remain pending. No W1 work was resumed.

**Current task:** STOP for Manager review and Owner device acceptance. Resume only on a new instruction.
