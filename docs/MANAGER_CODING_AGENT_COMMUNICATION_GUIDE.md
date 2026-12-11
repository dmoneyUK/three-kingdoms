# Manager–Coding Agent Communication Guide

This guide defines a reusable communication pattern for a Manager Agent and a Coding Agent. It standardizes how they route task notices, confirm receipt, report delivery, request corrections and resume work. It does **not** grant task authority, expand scope, replace project workflows, or waive review, CI, deployment, privacy or safety gates. The project's existing authority model always controls.

## 1. Keep authority, evidence and communication distinct

- The authorized project owner or delegate controls task scope, approvals and external acceptance.
- The Manager publishes or points to the executable task specification, assigns work, and independently reviews delivery.
- The Coding Agent implements only authorized work, records factual progress in its own handover, and does not accept its own work.
- The task specification defines what may be done. The handover records what has happened. CI, deployment and acceptance records provide evidence. The message channel only routes and acknowledges those records.
- A message, an ACK, a green CI run or a deployment does not by itself authorize a new task, establish acceptance, or permit a merge.

Use one agreed durable channel for the pair. A repository-controlled append-only message ledger is preferred; an existing issue, document or equivalent may be used when both roles can read it and updates are durable. A direct Codex message should point to the ledger entry and task specification, rather than becoming the only copy of task instructions.

## 2. Ledger format and message types

Assign each entry a unique, immutable ID such as `MSG-000001`. Every entry should contain:

| Field | Purpose |
| --- | --- |
| `message_id` | Stable ID for this entry |
| `timestamp_utc` | When it was written |
| `from` / `to` | `MANAGER` or `CODING_AGENT` |
| `kind` | `TASK_AVAILABLE`, `INFO`, `ACK`, `DELIVERED`, `BLOCKED`, `CHANGES_REQUESTED` or `ACCEPTED` |
| `task_id` | Stable task identifier, or `none` for a communication-only probe |
| `spec_ref` | Immutable link or revision of the governing task specification |
| `in_reply_to` | Prior message ID, or `none` |
| `source_sha` / `evidence_ref` | Exact source and CI/deployment evidence when applicable; otherwise `none` |
| `payload` | Brief, factual instruction or result |

Append new entries; do not rewrite, delete or silently reorder an earlier message. Before writing, read the latest ledger revision and check whether the same message already exists. For GitHub contents updates, use the current blob SHA or an equivalent concurrency guard. If another writer wins the race, reread, deduplicate and append once. Never put credentials, tokens, private user data or hidden application state in the ledger.

Route by `to`, `message_id` and `in_reply_to`, not by assuming the physical last line is addressed to the current reader. An ACK or delivery must refer to the exact message it answers.

## 3. Manager dispatch

1. Ensure the task has a current, authorized specification with clear outcome, boundaries, validation and stop conditions. Publish that specification before announcing the task.
2. Append one `TASK_AVAILABLE` entry containing the task ID, immutable specification reference, predecessor or eligibility conditions, and a short instruction. Use `INFO` for non-actionable updates.
3. When the project's communication route permits direct notification, resolve the existing Coding Agent session and verify its identity and state. Send one concise message containing the ledger ID, canonical ledger URL and task-spec link. Do not create a competing session, interrupt active work or repeatedly resend the same notice.
4. Treat a successful send call as an attempted notification only. Record activation only if observed; record receipt only after a matching ACK or other explicit confirmation. The durable ledger remains the source of truth if the session is unavailable or busy.

## 4. Coding Agent receipt and progress

1. At startup or the next safe work boundary, read the latest ledger and identify the newest unanswered actionable entry addressed to the Coding Agent. Check the task specification, required approvals, exact scope and current handover before acting.
2. Append one `ACK` referencing the received message. An ACK means “received and understood”; it is not approval to change scope or evidence that work is complete. If required authorization is missing, acknowledge and report the specific blocker rather than starting implementation.
3. Keep detailed progress, test results and resume instructions in the Agent-owned handover. Use ledger messages for task routing and meaningful handoff points, not as a stream of every command or intermediate thought.
4. Continue only within the authorized task. Routine implementation and validation choices follow the project workflow; a message cannot bypass a required human decision or external safety gate.

## 5. Delivery, blockage and independent review

When the authorized work reaches its delivery boundary, the Coding Agent should:

1. Update its own handover with the current status, exact source SHA/ref, focused validation, exact CI results, deployment evidence if required, limitations and next reviewer action.
2. Append one `DELIVERED` entry referencing the task notice, immutable source, exact CI/deployment evidence and handover. Use a status such as `PENDING_REVIEW` where the project's workflow defines it. Do not claim acceptance.
3. If an actual external, authority, security or safety blocker prevents progress, append `BLOCKED` with the precise reason, evidence, affected action and decision or access needed. A normal fixable coding or CI failure is not automatically an external blocker.
4. Where authorized, notify the verified idle Manager once with the immutable delivery or blocker entry ID and URL, asking for independent review or action. If the Manager is busy, paused or unreachable, leave the ledger as the durable handoff and do not poll or repeatedly send messages.

The Manager reviews the actual immutable source and evidence, then appends either `CHANGES_REQUESTED` with a concrete correction linked to the same task, or `ACCEPTED` with the exact accepted scope and SHA. Acceptance, product-owner acceptance, merge and deployment remain distinct states. Only the role authorized by the project may record each decision or execute each release step.

## 6. Corrections, resume and closure

- A correction entry identifies the finding, expected behavior, relevant source/test area, required regression and applicable delivery gates. It links to the previous delivery and keeps the same task ID unless the authorized task owner explicitly changes it.
- The Coding Agent reads the correction, ACKs once, preserves compatible work and continues under the existing task's permissions and repair policy. A correction does not reset budgets or supersede unrelated project rules.
- A pause, cancellation, scope change or resumption must come from the authority designated by the project. A ledger message from an unauthorized sender cannot change that authority.
- At task closure, the Manager records the review decision and any accepted follow-on or remaining limitation. Do not invent a successor task from a delivery message.
- Avoid background polling, permanent watchers and timer-based repeated notifications unless separately authorized and bounded. Recheck the ledger at the project's defined work boundaries instead.

## 7. Minimal message examples

```markdown
### MSG-000041
- `timestamp_utc`: 2026-01-01T12:00:00Z
- `from`: `MANAGER`
- `to`: `CODING_AGENT`
- `kind`: `TASK_AVAILABLE`
- `task_id`: `TASK-123`
- `spec_ref`: https://example.invalid/project/spec/immutable-revision
- `in_reply_to`: `none`
- `source_sha`: `none`
- `evidence_ref`: `none`
- `payload`: This task is authorized under the linked specification. Read it and the current handover, then acknowledge this message before reporting the first milestone.

### MSG-000042
- `timestamp_utc`: 2026-01-01T12:02:00Z
- `from`: `CODING_AGENT`
- `to`: `MANAGER`
- `kind`: `ACK`
- `task_id`: `TASK-123`
- `spec_ref`: https://example.invalid/project/spec/immutable-revision
- `in_reply_to`: `MSG-000041`
- `source_sha`: `none`
- `evidence_ref`: `none`
- `payload`: Received the task and specification. I will follow the stated scope and report delivery or a concrete blocker through this ledger.

### MSG-000043
- `timestamp_utc`: 2026-01-01T14:30:00Z
- `from`: `CODING_AGENT`
- `to`: `MANAGER`
- `kind`: `DELIVERED`
- `task_id`: `TASK-123`
- `spec_ref`: https://example.invalid/project/spec/immutable-revision
- `in_reply_to`: `MSG-000041`
- `source_sha`: `0123456789abcdef0123456789abcdef01234567`
- `evidence_ref`: https://example.invalid/project/ci/run/456
- `payload`: Delivered for independent review. Handover: https://example.invalid/project/handover/immutable-revision . Status: PENDING_REVIEW. The listed CI and deployment evidence is tied to the source SHA above.
```
