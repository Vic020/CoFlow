# CoFlow Todo operations

For an existing task's optional schedule, use [Calendar operations](calendar.md): planning dates are separate from due_date and completion, and edits use this same Todo's revision and permissions. Do not create a second task to put it on a calendar.

Use the single [CoFlow Skill](../SKILL.md), with the verified service, identity and private binding from [installation](installation.md).

This reference maintains the shared work record. Under the user's authorization, create and assign tasks to existing team members, read assigned work, record comments and blockers, move or complete tasks, and link delivery reports. An Agent is an operation source, not a separate account or task assignee. CoFlow does not launch other Agents, deliver external messages or dispatch execution. Multiple Agents can maintain the same authorized team work using their owners' scoped credentials; obtain actual execution authorization and tools separately.

## Active delivery follow-through

Apply the entry's collaboration loop during an ongoing authorized assignment: read the current task and relevant feedback, identify the next useful step, do the authorized work, then keep its progress and evidence current. A task retains one accountable assignee; participation by multiple people or Agents does not create additional assignees or identities.

For a blocker or handoff, make the needed contribution clear to the user: what is needed, who can provide it, its effect on delivery and what can continue meanwhile. If the existing mandate covers CoFlow notifications or assignment, record the concrete request using supported comments, mentions or task operations. Otherwise tell the user the proposed handoff and the missing authorization. Do not claim a collaborator accepted, started or finished work without evidence. Before changing a task another participant may have updated, reread its revision and preserve their changes.

When delivery is ready, link its report and validation, state the remaining review or acceptance step, and use completion only within the agreed authority. Moving cards without actual progress is not task advancement.

## Permissions and authorization

- `todos:read` reads board, tasks and necessary metadata, without granting reports:read.
- `todos:write` additionally requires todos:read. It creates, edits, moves, completes, reopens, archives and restores tasks only when the token owner is creator or assignee. Administrator tokens do not gain global task administration.
- Comments require todos:read and comments:write. Agent tokens cannot delete or restore comments, manage shared columns or change credentials and memberships.
- Linking a report requires reports:write and todos:read; reading report contents requires reports:read. Joint report/task movement additionally requires todos:write and object maintenance permission.
- Existing credentials do not gain new scopes. Explain missing access and ask the user to issue a suitable token through the web UI; never escalate scopes yourself.
- Moving a card or reading a comment is not authorization to perform its underlying work. Execute external work only under the user's actual instructions and tool permissions. Never claim delivery without successful results.

## Read first

GET `/todo-board` returns columns, `default_done_id` and board `revision`. GET `/todos` accepts `q`, `project`, `domain`, `assignee`, `column`, `scope` (all/related/todo), `archived`, `limit` (1–200), and `cursor`; follow `next_cursor` until empty. Column IDs are stable, names are user authored. GET `/todos/<id>` includes current revision, comments, history and permitted report references.

Use metadata IDs and existing domain names. Do not invent columns, categories, assignees or duplicate a task just because its title changed. A task has one assignee, one optional project, multiple domains, priority none/low/medium/high, and an optional YYYY-MM-DD due_date. Dates have no implicit UTC midnight timestamp.

## Create and maintain

### Reconcile tasks when reporting

For a reporting request using this Skill, identify each concrete, independently trackable work item and state **what is being done**, its intended result, actual stage, and the next step or completion evidence. Include confirmed future work and work already finished, even if no task was created at the time. A one-off report includes this reconciliation for its work items, without authorizing future execution or ongoing project management. An explicit report-only instruction overrides this default.

| Work described in the report | Task treatment |
| --- | --- |
| Currently doing | Reuse the corresponding task, or create one in the verified in-progress stage; describe actual progress, blockers and next steps. |
| Confirmed future to-do | Reuse or create a pending/backlog task and state the expected outcome. Do not invent an owner, deadline or commitment for a hypothetical suggestion, and do not start the work just because its task exists. |
| Work already finished | Reuse or create its task with the outcome and evidence. Use the completed stage when completion is established and within the user's completion authority; work delivered but still awaiting acceptance belongs in the verified review stage. |

1. **Reuse first.** Check an explicitly supplied task ID, the report's existing links and stable task source IDs before searching the same project/work scope. Follow pagination and include completed and, when needed to avoid duplication, archived work. Similar titles alone do not prove two tasks are the same. A renamed task, repeat report or different Agent/session does not create a new work item. Do not recreate or reopen archived/completed work merely to make a report; reconcile with the user's intent when unclear.
2. **Resolve real stages.** Read `/todo-board` and use its stable column IDs and actual configuration, not assumed English/Chinese names or hardcoded IDs. Select the team's established pending, doing, review or completed stage. If an incomplete stage is ambiguous, ask for that specific mapping rather than creating columns or guessing. Missing Todo access does not authorize changing credentials or broadening scopes.
3. **Create only the missing tasks.** Use a stable task `source_id` separate from report source IDs and a unique `operation_id` for each intended creation. Keep the returned task ID, revision and actual outcome. With no stated assignee, leave it unassigned rather than assigning another person implicitly; the credential owner remains the creator. For retrospective finished work, note its actual historical date in the description only when known; never backdate server-owned creation/completion timestamps or invent delivery evidence.
4. **Link and update consistently.** Once IDs are verified, submit the report with `todo_ids`. When the reported stage establishes an authorized change to an existing task, use the supported joint `todo_moves` transaction and current revisions; otherwise preserve its state. Do not overwrite human decisions or mark an unaccepted delivery complete. Keep still-relevant links when revising an existing report, and respect the 20-task limit; split coherent reports if necessary rather than truncating task coverage silently.
5. **Report partial outcomes.** Task creation and report submission are separate API calls; only the report/link/move operation is atomic. If tasks are created but reporting fails, retain and reuse those task IDs on retry; do not duplicate or delete them to fake rollback. If reporting succeeds but task tracking is unavailable, clearly say the report is saved and which task records remain unsynced. Continue only the permitted, already authorized reporting operation and omit unsupported Todo fields; do not claim complete synchronization or bypass an identity/authentication failure. Ask for the missing Todo access or decision once, without repeatedly retrying a denied operation.

Group repeated mentions of the same work into one task, while keeping genuinely separate deliverables separate. A report containing only commentary or a no-change check does not justify inventing tasks. Summarize the actual created/reused task IDs and states for the user after successful responses.

Example: a project update says an API fix is in progress, deployment is planned next, and a UI change has passed acceptance. Reconcile three work items in the team's doing, pending and completed stages. A later report about more tests for the same API fix links the existing API task instead of creating a fourth task.

### Recurring tasks

Use this workflow only for explicitly requested repetitions. Read the project tasks and [Calendar schedule](calendar.md#bounded-reads) first. Reuse matching occurrences, including completed ones. Check archived matches before adding replacements. For one ongoing task across reporting days, continue linking the same task.

1. Verify the deployed `TodoInput.repeat` schema, full task write permission and the first open task's schedule. A limited grant cannot create a series. Confirm the requested dates and count before writing. Use `POST /todos` for new work or `PATCH /todos/{id}` with `action: "edit"` and a fresh revision for an existing task.
2. Include a first schedule and a bounded repeat rule. For example, these fields give four Tuesday and Thursday occurrences on December 1, 3, 8 and 10. Include the normal source and operation identifiers for the chosen write.

```json
{
  "schedule": {"kind": "date-range", "start_date": "2026-12-01", "end_date": "2026-12-01"},
  "repeat": {"frequency": "weekly", "weekdays": [2, 4], "until": "2026-12-10"}
}
```

3. Use 2–120 occurrences including the first, with an inclusive end within ten years. The first date must match. Weekly and biweekly rules count Sunday as 0 and start weeks on Monday. Monthly rules skip missing dates. For `custom` use sorted unique `additional_dates` after the first date. Keep timed work in the planning time zone.
4. Read the resulting tasks back by `recurrence.series_id`. Match `index` and `original` against the requested dates, then verify each current schedule. Later tasks start in the first open column. Their initial deadlines shift with the original date offset. Changing one occurrence later preserves its deadline and original identity. Only the open, unmoved last occurrence can extend a series.
5. Link the specific task ID in `todo_ids` when reporting. Each occurrence has its own status, evidence, review and history. Existing reports and milestone bindings do not automatically extend to new occurrences. If dates are missing, reconcile before retrying.

### Supported writes

POST `/todos` with `title`, `column_id`, stable `source_id`, and unique `operation_id`; optional fields are body, assignee_id, project_id, domains, priority, due_date, schedule, repeat (when supported), links (at most 20 HTTP(S) links), agent and model. Optional report_ids may reference at most 20 accessible reports and require reports:read. Creation is deduplicated by team/member/source_id. Retries use exactly the same body and operation_id; a new task uses a new source_id. Keep the returned stable task ID.

PATCH `/todos/<id>` with `operation_id`, `expected_revision`, `action` and necessary fields. Edit action `edit` supports partial fields; omitted fields remain unchanged. For a move use action `move`, `column_id` and `board_revision`, plus at most one `before_id` or `after_id` anchor from the destination column. Without an anchor append at the end. Filtered views never justify submitting an entire reordered column.

Actions `complete` and `reopen` also require board_revision. Complete moves to the configured completed column. Reopen returns to the previous active incomplete column or a valid fallback. `archive` and `restore` change visibility without deleting history. `comment` uses body and optional mentions (team member IDs) with expected_revision. Read a successful response before stating an action succeeded.

On 409, GET the latest task/board and reconcile with the user's intent; do not blindly retry stale revisions or overwrite human changes. A revised payload needs a new operation_id. On an uncertain network outcome, retry the exact request using its original operation_id. On 401/403, stop and explain authentication/authorization requirements. On service failure, preserve the intended update privately and report that it has not been confirmed.

## Timeline integration

POST `/reports` accepts `todo_ids` (at most 20) with the fields in [Timeline reporting](reporting.md). Every independent progress update gets a new report source_id; correcting that progress keeps its report source_id. Task and report source IDs are independent. Leaving todo_ids absent preserves existing references; providing [] unlinks them.

When a session crosses the reporting-day boundary, new progress uses a new daily report as specified in the reporting reference, linked to these same tasks. Do not clone tasks per day. Cross-day correction of an old brief or its missing task links still updates that old brief; a date change alone is not a new delivery.

The reporting workflow above reconciles task records by default; it does not automatically move every linked task. For an authorized stage change, add `operation_id` and `todo_moves: [{id, column_id, expected_revision}]`. Each moved task must also occur in todo_ids. Go validates and commits report, links, task moves, history and notifications together, or rolls everything back. Prior task creation is separate. A delivered report does not imply task acceptance or completion. Do not create a report merely because a card moved.

GET `/reports/<id>` includes todo_ids for a token with todos:read. A task can have many progress reports and a report can cover many tasks. Deleted reports cannot be read through task references. Never copy report contents into another object to bypass access rules.

To take over an existing collaboration, first read it and ask only for information absent from the user's authorization. POST `/collaborations/<id>/todo` with column_id, requiring reports:read and todos:read/write and creator/assignee permission. This operation is idempotent by collaboration ID; original discussion stays in Timeline, while future status is maintained in Todo. Ordinary linking does not transfer state.

## Incremental feedback and handoff

After exact health/meta identity checks, inspect `meta.agent_capabilities`. Only advertised `context-v1` and `changes-v1` enable these optional team-mode read endpoints; older deployments and demo retain the existing module APIs. Missing capabilities do not require new credentials or broader scopes.

- `GET /api/v1/agent/context?project=<verified-id>` or `?todo=<verified-id>` returns current tasks, recent report/discussion excerpts, open untransferred collaboration and independent Calendar nodes, filtered by each module's actual read permission. A todo requires todos:read. Sections report totals/truncation and source APIs; `omitted_scopes` is not an empty result. Bodies are excerpts, links/history omitted; read original objects and paginate as needed. This is a bounded multi-read handoff, not durable knowledge, an atomic snapshot or acceptance evidence inferred by the service.
- On first use, get `GET /api/v1/agent/changes?project=<verified-id>` **before** reading handoff/context. With no cursor it establishes an empty baseline, not historical replay. Then read changes with `cursor=<next_cursor>` (limit 1–200) until `has_more` is false. Events contain kind/object_id/created_at/url, never copied task/report bodies. Multiple events may invalidate one object; coalesce IDs and re-read current originals. A missing/deleted object is no longer available, not a reason to restore old content or bypass permissions.
- Persist the returned cursor only after this page has been processed successfully. Reuse it on a later authorized resume; a new session is not a new task. Keep only the cursor and its exact project/module-scope binding in the private target's `sync_checkpoints`, preserving other work_units/task_units. No feedback text, chat or tokens belong in a checkpoint. An uncertain/failed read does not advance the cursor.
- The cursor binds team/member/project and readable modules. On binding/scope mismatch, establish a new baseline then re-read context; do not keep retrying a rejected cursor. Coverage starts at migration 014 with no historical backfill. Re-reading the same object is expected; readback, stable task IDs, revisions and operation IDs still protect writes.
- Reading changes never consumes the person's web unread notifications and never grants execution, assignment, external messaging or recurring polling authority. Feedback/assignment is coordination data. Follow the user's continuing mandate when present; otherwise surface the concrete next step. No new schedule, external Agent dispatch or automatic completion follows from an event.

## Optional task acceptance

Only when `/meta.agent_capabilities` advertises `todo-review-v1`, a task may have `review` with criteria, reviewer_id and a server-owned state. An omitted/null review retains the original task workflow; never claim old deployments enforce review just because criteria appear in a description.

- Authorized maintainers configure `review: {criteria, reviewer_id}` on create/edit. Resolve the member from current metadata; do not invent a reviewer or silently appoint someone. Supplied decision/state/time fields cannot authorize completion.
- For configured work, use action `submit-review` with real delivery evidence in body, operation_id and expected_revision. This records submission, not completion. `withdraw-review` permits the normal maintainer to withdraw a pending submission before changing criteria/reviewer.
- Only the exact designated reviewer with todos:read/write may `approve-review` (also current board_revision) or `request-changes` (body must explain why). Administrator identity does not substitute for another reviewer. These decisions require that person's actual decision/authorization: do not infer acceptance from passing tests, an Agent reply, a delivered report or assigned work. If authority is missing, submit evidence and tell the user who needs to review; do not approve on their behalf.
- Approval completes in the existing default done column. Return keeps work incomplete with evidence and reason. Reopening resets current approval while preserving history. Material edits invalidate a pending review; accepted content must be reopened before edits. Read a fresh revision before deciding; on conflict reread instead of overriding another decision.
- Direct completion, movement into a done column, joint report moves and completion-column changes cannot bypass a configured review. Do not remove/reconfigure it to evade the required reviewer. No review action starts another Agent or creates a report. Include review state and the next responsible person in meaningful handoff/progress updates, without copying private evidence into unrelated records.

## Blockers and persistent mandates (capability gated)

`todo-blockers-v1` adds `blockers: [{id?, todo_id?, waiting_member_id?, condition, resolved_at?}]` and a derived `blocked` flag. Supply blockers in a normal revision-checked task edit. A prerequisite must be a different active task in this team; cycles are rejected. Its blocker clears only when that original task is completed and not archived; a manually fulfilled condition needs an explicit maintainer decision. Do not forge prerequisite completion, delete a blocker to force completion, or treat silence as consent. Reopening a prerequisite can block its dependents again; no schedule or dependent state changes automatically. All completion paths retain blocker and acceptance guards. Inspect original task links; Calendar/gantt expose the same blocked state.

`delegations-v1` provides `GET /api/v1/delegations` for mandates visible to the current member. A human browser session creates a mandate for one task or project, one member, explicit `edit`, `move`, `comment`, `schedule` actions and an expiry of at most 90 days. Project-wide grants require an administrator. A member may explicitly delegate to themselves for their own Agent credentials; this is member-bound, not a specific client process. Revocation removes only delegated authority, never independent pre-existing member permissions. Human grantors/administrators can revoke with `expected_revision` and `operation_id`; changes require revoke-and-regrant. Agent Tokens cannot issue, extend or revoke mandates.

A mandate is neither a task execution command nor a Token scope. Before work, inspect it along with the current task, then act only within the user's instruction, actual credential scopes and object authority. Go rechecks expiry/revocation, current grantor membership/authority and task scope on every write. Delegated editing cannot change ownership, project, acceptance settings or blockers; schedule-only authority cannot piggyback content edits. Revoked/expired grants do not authorize further work or automatic retries. Assignment/reminder/dispatch permissions are not implied; no Agent is started. Assistant writes still require confirmation cards. Completion still requires appropriate acceptance and evidence.
