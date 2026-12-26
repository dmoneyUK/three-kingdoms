# AI Player — Current Handover

## FND-PORT-02D2A / ordinary Test Lu Xun · PENDING_REVIEW

Local test candidate `2b69732834d6f6b8fd46ea8b9f23bfbf9a39b55f` adds the W05 optional-wait same-store restart witness and its narrow local runner allowlist. No runtime changes. Prior source `db00654aeb6fecd07d5ae468665dc79c174e0023` and boundary tests `a109dc149c0335bb2d020a62fa35baae4c33e0a7` remain unchanged. This is a local candidate, not Main acceptance.

**Latest §0.1 evidence.** The real protected Lu Xun fixture reaches W05, restarts the Worker on the same durable store, checks the original pending and actor and private projection boundary, then applies Second Wind as the original actor. It observes W06 and phase resume, one draw, physical-card conservation, exact S/P and final ACK deltas, and no remaining permit, scratch or Bot Work. The one focused bot-runtime invocation passed 1/1 (1.85s case, 2.21s API). Log `/private/tmp/02d2a-optional-w05-restart.log`, SHA256 `b65143d51e179c9f41a098e485ae4f68666489ebed46c4e75a945bc8f1c54978`. Targeted ESLint, Node syntax and diff check passed.

**Existing evidence.** `a109dc14` covers stale choices and committed-W06 restart. Focused cases each passed 1/1, with logs `/private/tmp/02d2a-stale-boundaries-2.log` and `/private/tmp/02d2a-committed-w06-restart-2.log`. Earlier setup failures were an unarmed commit-loss hook and a runner preflight rejection of an anchored test name before Worker startup. Their logs remain `/private/tmp/02d2a-stale-boundaries.log` and `/private/tmp/02d2a-committed-w06-restart.log`. The registered-phase-resume restart at `db00654a` is separate evidence.

**Next.** Manager independently reviews this local candidate and its evidence. No source push, CI, cloud, deployment, activation, or successor was performed or authorized by this correction.
