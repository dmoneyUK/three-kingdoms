# UX3 Coding Agent Handover

## GPP v0.5 UX3 source audit — complete; awaiting shared protocol

- **Status:** WP1-A/B/R1/R2 remains closed and integrated. The requested audit of clock consumers, actual header transport, and room-instance retirement is complete. No source implementation, tests, CI, or deployment were performed. WP2–WP4 remain **NOT RELEASED**.
- **Sync:** `origin/main` `ede97425b5e2a3b9d94758a11924d28a7a54d29e` is an ancestor of `ux3` `33b1721fea73cb1bd1b45a8339cc571eff5207ea`; no merge was needed. The latest unified CI moving-ref change (`fix(ci): use moving shared staging workflow ref`) remains in place.
- **Manager delta:** [Issue #9 source audit](https://github.com/dmoneyUK/three-kingdoms/issues/9#issuecomment-7596270112) records the exact producer-to-consumer clock chain and invalid/stale recommendations; current GET/POST header behavior, local-only response-header evidence, malformed validator/304 policy; and same-code/new-instance retirement gap plus required scope and regression coverage.
- **Key unresolved shared decision:** GPP must reconcile the numeric RTT/freshness policy and finalize the shared clock/header/instance protocol. The audit does not select the unapproved 10-second RTT candidate.

**Next action:** Wait for GPP's shared protocol and Manager's corresponding Design update. Do not reimplement WP1 or start WP2–WP4 without a new release.
