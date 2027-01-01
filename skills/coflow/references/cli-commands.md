# CoFlow CLI command list

<!-- Generated from apps/cli/commands.json. Run node scripts/sync-cli-reference.mjs. -->

This table lists all 154 registered commands. See the [CLI guide](cli.md) for workflows and `coflow help COMMAND --json` for flags and examples in your installed version.

Commands marked Browser accept `--submit` for a tracked request or `--prepare` for a local draft. Review either in **Agent credentials → Review CLI request**. Device login and grant instead use a browser pairing code. Scope cells show the scopes declared for the command. Identity, workspace and object permissions still apply.

| Usage | Purpose | Effect | Declared scopes |
| --- | --- | --- | --- |
| `coflow account preferences` | Read your language and display preferences. | read · Browser | — |
| `coflow account show` | Read your account and workspace memberships. | read · Browser | — |
| `coflow account update-preferences --file input.json` | Change your language or display preferences. | write · Browser | — |
| `coflow account update-profile --file input.json` | Edit your user profile. | write · Browser | — |
| `coflow activity follow --kind KIND --id ID` | Follow one project, member, report or task. | write | `activity:read`, `activity:write` |
| `coflow activity follows` | List the projects, members, reports and tasks you follow. | read | `activity:read` |
| `coflow activity list` | Read visible workspace activity, starred events or your own actions. | read | `activity:read` |
| `coflow activity unfollow --kind KIND --id ID` | Unfollow one project, member, report or task. | write | `activity:read`, `activity:write` |
| `coflow ai action-confirm --id ID --file input.json` | Confirm a reviewed assistant proposal. | write · Browser | — |
| `coflow ai action-edit --id ID --file input.json` | Edit a pending assistant proposal. | write · Browser | — |
| `coflow ai budget-set --id ID --limit N --revision REV` | Set the monthly request limit of a shared team model configuration. | write · Browser | — |
| `coflow ai budget-show --id ID` | Review monthly usage and the budget revision of a shared team model configuration. | read · Browser | — |
| `coflow ai chat --file input.json` | Send a message to the assistant. | write · Browser | — |
| `coflow ai config-change --id ID --file input.json` | Update a model configuration. | write · Browser | — |
| `coflow ai config-create --file input.json` | Save a model configuration. | write · Browser | — |
| `coflow ai config-delete --id ID --file input.json` | Remove a model configuration. | write · Browser | — |
| `coflow ai config-list` | List model configurations and available team budget status. | read · Browser | — |
| `coflow ai config-verify --file input.json` | Check a draft model configuration before saving. | write · Browser | — |
| `coflow ai config-verify-saved --id ID` | Check a saved model configuration. | write · Browser | — |
| `coflow ai context-organize --file input.json` | Organize scoped Context with AI and check saved items and errors. | write · Browser | — |
| `coflow ai conversation-change --id ID --file input.json` | Edit, archive or restore a conversation. | write · Browser | — |
| `coflow ai conversation-create --file input.json` | Start a conversation. | write · Browser | — |
| `coflow ai conversation-list` | Find conversations. | read · Browser | — |
| `coflow ai conversation-show --id ID` | Read a conversation. | read · Browser | — |
| `coflow ai job-change --id ID --file input.json` | Update a scheduled job. | write · Browser | — |
| `coflow ai job-create --file input.json` | Create a scheduled job. | write · Browser | — |
| `coflow ai job-list` | Read scheduled jobs. | read · Browser | — |
| `coflow ai job-preview --timezone TIMEZONE --local-time LOCAL-TIME --weekdays WEEKDAYS` | Preview the next scheduled run. | read · Browser | — |
| `coflow ai job-runs --id ID` | Read scheduled job runs. | read · Browser | — |
| `coflow ai mcp-approve --id ID --file input.json` | Approve reviewed MCP tools. | write · Browser | — |
| `coflow ai mcp-create --file input.json` | Add an MCP connection for review. | write · Browser | — |
| `coflow ai mcp-list` | List MCP connections, revisions and available OAuth status. | read · Browser | — |
| `coflow ai mcp-oauth-disconnect --id ID --revision REV` | Disconnect an OAuth MCP connection locally. | write · Browser | — |
| `coflow ai mcp-oauth-refresh --id ID --revision REV` | Refresh an OAuth MCP connection. | write · Browser | — |
| `coflow ai mcp-oauth-revoke --id ID --revision REV` | Revoke local OAuth access and request revocation at the MCP provider. | write · Browser | — |
| `coflow ai mcp-oauth-start --id ID --revision REV` | Start browser authorization for an OAuth MCP connection. | write · Browser | — |
| `coflow ai mcp-verify --id ID` | Verify an MCP connection. | write · Browser | — |
| `coflow ai models --file input.json` | Read model IDs offered by a provider. | write · Browser | — |
| `coflow ai preference --file input.json` | Choose your default assistant configuration. | write · Browser | — |
| `coflow ai template-create --file input.json` | Save a task template. | write · Browser | — |
| `coflow ai template-list` | List task templates. | read · Browser | — |
| `coflow ai web-config-change --id ID --file input.json` | Update a web search configuration. | write · Browser | — |
| `coflow ai web-config-create --file input.json` | Save a web search configuration. | write · Browser | — |
| `coflow ai web-config-delete --id ID --file input.json` | Remove a web search configuration. | write · Browser | — |
| `coflow ai web-config-list` | List web search configurations. | read · Browser | — |
| `coflow ai web-config-verify --file input.json` | Check a draft web search configuration. | write · Browser | — |
| `coflow auth check --scope SCOPES` | Check the current credential for missing permissions without requesting changes. | read | — |
| `coflow auth grant --space TEAM_ID --todo TODO_ID [--days 1] [--scope SCOPES]` | Ask a person to allow this CLI to work on one task or one project's tasks. | write | — |
| `coflow auth list` | List issued credentials in this space. | read · Browser | — |
| `coflow auth login [--space TEAM_ID] [--days 7] [--scope SCOPES]` | Sign in to CoFlow from a browser, even when the CLI runs on another machine. | write | — |
| `coflow auth logout` | Revoke this CLI login and remove its local credential. | write | — |
| `coflow auth permissions [--add SCOPES] [--remove SCOPES]` | Ask the owner to review scope changes for the current manual token. | write · Browser | — |
| `coflow auth revoke --id ID` | Revoke a credential from your account. | write · Browser | — |
| `coflow auth status` | Check the saved CLI login online and see when it expires. | read | — |
| `coflow calendar change --id EVENT_ID --file change.json` | Edit or archive a calendar node. | write | `calendar:read`, `calendar:write` |
| `coflow calendar create --file event.json` | Create a calendar node. | write | `calendar:read`, `calendar:write` |
| `coflow calendar list --from 2026-11-01 --to 2026-11-08` | Read planned work, milestones and calendar nodes. | read | — |
| `coflow calendar reports --from FROM --to TO` | Read progress reports by calendar date. | read | `reports:read` |
| `coflow calendar reschedule --file input.json` | Change the planned dates for several tasks together. | write · Browser | — |
| `coflow calendar show --id EVENT_ID` | Read the details of a calendar node. | read | `calendar:read` |
| `coflow catalog change --kind KIND --id ID --file input.json` | Rename or archive a project or domain. | write · Browser | — |
| `coflow catalog create --kind KIND --file input.json` | Create a project or domain. | write · Browser | — |
| `coflow catalog list` | List project and domain IDs. | read | `reports:read` |
| `coflow catalog merge --kind KIND --id ID --file input.json` | Merge a project or domain into another. | write · Browser | — |
| `coflow catalog order --kind KIND --file input.json` | Reorder projects or domains. | write · Browser | — |
| `coflow collaboration change --id ID --file input.json` | Respond to or close a collaboration request. | write | `comments:write` |
| `coflow collaboration convert --id ID --file input.json` | Turn a collaboration request into a task. | write | `todos:read`, `todos:write`, `reports:read` |
| `coflow collaboration create --file input.json` | Ask a teammate for help. | write | `comments:write` |
| `coflow collaboration list` | Read active collaboration requests. | read | `reports:read` |
| `coflow comment --id REPORT_ID --body "Thanks for the update"` | Reply to an existing report. | write | `comments:write` |
| `coflow context change --id CONTEXT_ID --file change.json` | Update knowledge using the latest record. | write · Optional browser | `context:read`, `context:write` |
| `coflow context create --file context.json` | Save knowledge for review. | write | `context:read`, `context:write` |
| `coflow context graph` | Read the links between knowledge and its sources. | read | `context:read` |
| `coflow context search --project PROJECT_ID` | Find knowledge by project or keyword. | read | `context:read` |
| `coflow context show --id CONTEXT_ID` | Read a knowledge entry and the records behind it. | read | `context:read` |
| `coflow context tree --project PROJECT_ID` | Read the project knowledge directory. | read | `context:read` |
| `coflow data detail --metric todos_completed --from 2026-11-01 --to 2026-11-08` | Read the original links behind one count. | read | — |
| `coflow data summary --from 2026-11-01 --to 2026-11-08` | Read progress and task counts. | read | — |
| `coflow delegation change --id ID --file input.json` | Respond to or end a work delegation. | write · Browser | — |
| `coflow delegation create --file input.json` | Start an ongoing work delegation. | write · Browser | — |
| `coflow delegation list` | Read ongoing work delegations. | read | `todos:read` |
| `coflow handoff changes --project PROJECT_ID` | Check for updates after your last read. | read | — |
| `coflow handoff read --todo TODO_ID` | Read the facts needed to pick up existing work. | read | — |
| `coflow inbox list` | List your notifications, unread messages or requests needing a response. | read · Optional browser | `activity:read` |
| `coflow inbox read --id NOTIFICATION_ID` | Mark one message as read. | write · Optional browser | `activity:read`, `activity:write` |
| `coflow invite create --file input.json` | Invite a person to the selected space. | write · Browser | — |
| `coflow invite list` | Read pending invitations. | read · Browser | — |
| `coflow invite revoke --id ID` | Revoke a pending invitation. | write · Browser | — |
| `coflow list` | Read reports and find the report IDs you need. | read | `reports:read` |
| `coflow member remove --id ID` | Remove a member and revoke their access to the space. | write · Browser | — |
| `coflow member role --id ID --file input.json` | Change a workspace member's role. | write · Browser | — |
| `coflow milestone archive --id MILESTONE_ID --revision 2 --operation-id OP_ID` | Archive the milestone and retain linked records. | write | `milestones:read`, `milestones:write` |
| `coflow milestone bind --id MILESTONE_ID --kind todo --target TODO_ID --revision 2 --operation-id OP_ID` | Link one existing source. | write | `milestones:read`, `milestones:write` |
| `coflow milestone change --id MILESTONE_ID --file change.json` | Apply a milestone change by action. | write | `milestones:read`, `milestones:write` |
| `coflow milestone checkin --id MILESTONE_ID --file checkin.json` | Record a dated observation, note or report. | write | `milestones:read`, `milestones:write` |
| `coflow milestone create --file milestone.json` | Create a release, goal or campaign. | write | `milestones:read`, `milestones:write` |
| `coflow milestone edit --id MILESTONE_ID --file edit.json` | Edit a milestone using its complete specification. | write | `milestones:read`, `milestones:write` |
| `coflow milestone finish --id MILESTONE_ID --revision 2 --operation-id OP_ID` | Mark the milestone done without releasing software. | write | `milestones:read`, `milestones:write` |
| `coflow milestone links --project PROJECT_ID --kind todo --id TODO_ID` | Find milestones linked to a source. | read | `milestones:read` |
| `coflow milestone list --project PROJECT_ID --status active` | List milestones with progress, linked work and history. | read | `milestones:read` |
| `coflow milestone move --id MILESTONE_ID --file move.json` | Reschedule a planned period and eligible tasks. | write | `milestones:read`, `milestones:write`, `todos:read`, `todos:write` |
| `coflow milestone options --project PROJECT_ID` | Find work and evidence available for linking. | read | `milestones:read` |
| `coflow milestone plan --id MILESTONE_ID --file plan.json` | Create the planned Todo steps for explicit dates. | write | `milestones:read`, `milestones:write`, `todos:read`, `todos:write` |
| `coflow milestone preview --file preview.json` | Validate a milestone change without saving. | preview | `milestones:read`, `milestones:write` |
| `coflow milestone reopen --id MILESTONE_ID --revision 2 --operation-id OP_ID` | Return a done or archived milestone to active. | write | `milestones:read`, `milestones:write` |
| `coflow milestone restore --id MILESTONE_ID --file restore.json` | Restore a skipped period and its tasks. | write | `milestones:read`, `milestones:write`, `todos:read`, `todos:write` |
| `coflow milestone show --id MILESTONE_ID` | Read one milestone, its revision and evidence. | read | `milestones:read` |
| `coflow milestone skip --id MILESTONE_ID --file skip.json` | Skip a planned period and archive its untouched tasks. | write | `milestones:read`, `milestones:write`, `todos:read`, `todos:write` |
| `coflow milestone unbind --id MILESTONE_ID --kind todo --target TODO_ID --revision 2 --operation-id OP_ID` | Remove a direct source link without deleting the record. | write | `milestones:read`, `milestones:write` |
| `coflow report --file report.json` | Send a progress report from a JSON file. | write | `reports:write` |
| `coflow report classify --id ID --file input.json` | Change a report's project and domains. | write · Browser | — |
| `coflow report comment --id REPORT_ID --body TEXT` | Reply to an existing report. | write | `comments:write` |
| `coflow report comment-delete --id ID --comment COMMENT` | Move a comment to the trash. | write · Browser | — |
| `coflow report comment-restore --id ID --comment COMMENT` | Restore a deleted comment. | write · Browser | — |
| `coflow report comment-trash --id ID` | Find deleted comments for a report. | read · Browser | — |
| `coflow report delete --id ID --file input.json` | Move a report to the trash. | write · Browser | — |
| `coflow report edit --id ID --file input.json` | Edit a report by its record ID. | write · Browser | `reports:write` |
| `coflow report history --id ID` | Read report revisions. | read | `reports:read` |
| `coflow report list --project PROJECT_ID` | Read recent reports and find their IDs. | read | `reports:read` |
| `coflow report restore --id ID` | Restore a deleted report. | write · Browser | — |
| `coflow report show --id REPORT_ID` | Read a report and its links. | read | `reports:read` |
| `coflow report status --id ID --file input.json` | Change a report status. | write | `reports:write` |
| `coflow report trash` | Find deleted reports. | read · Browser | — |
| `coflow report upsert --file report.json` | Send or correct a progress report. | write | `reports:write` |
| `coflow request status --id ID` | Check a submitted browser request without executing it. | read | — |
| `coflow space create --file input.json` | Create a workspace. | write · Browser | — |
| `coflow space list` | List spaces with a saved CLI login on this server. | read | — |
| `coflow space use --space TEAM_ID` | Select which saved space the CLI should use by default. | local | — |
| `coflow todo approve-review --id ID --revision REVISION --operation-id OPERATION_ID --board-revision BOARD_REVISION` | Accept the submitted evidence and complete the task. | write | `todos:read`, `todos:write` |
| `coflow todo assign --id ID --revision REVISION --operation-id OPERATION_ID --member MEMBER` | Assign an existing task to a member. | write | `todos:read`, `todos:write` |
| `coflow todo board` | Find column IDs and the latest board revision. | read | `todos:read` |
| `coflow todo change --id TODO_ID --file change.json` | Edit, move, submit or reopen a task using its current revision. | write | `todos:read`, `todos:write` |
| `coflow todo column-change --id ID --file input.json` | Edit, move or archive a board column. | write | `todos:read`, `todos:write` |
| `coflow todo column-create --file input.json` | Add a board column. | write | `todos:read`, `todos:write` |
| `coflow todo comment --id ID --revision REVISION --operation-id OPERATION_ID --body BODY` | Discuss a task and optionally mention teammates. | write | `todos:read`, `comments:write` |
| `coflow todo complete --id ID --revision REVISION --operation-id OPERATION_ID --board-revision BOARD_REVISION` | Complete a task that meets its acceptance conditions. | write | `todos:read`, `todos:write` |
| `coflow todo completions` | Read recorded task completions. | read | `todos:read` |
| `coflow todo create --file todo.json` | Create a task using a stable work ID. | write | `todos:read`, `todos:write` |
| `coflow todo list --project PROJECT_ID` | Find tasks in a project. | read | `todos:read` |
| `coflow todo move --id ID --revision REVISION --operation-id OPERATION_ID --board-revision BOARD_REVISION --column COLUMN` | Move a task to another board column. | write | `todos:read`, `todos:write` |
| `coflow todo reopen --id ID --revision REVISION --operation-id OPERATION_ID --board-revision BOARD_REVISION` | Reopen a completed task. | write | `todos:read`, `todos:write` |
| `coflow todo request-changes --id ID --revision REVISION --operation-id OPERATION_ID --body BODY` | Return a submission with an explanation. | write | `todos:read`, `todos:write` |
| `coflow todo schedule --id ID --revision REVISION --operation-id OPERATION_ID --start START --end END` | Plan an inclusive date range on Calendar and Gantt. | write | `todos:read`, `todos:write` |
| `coflow todo show --id TODO_ID` | Read a task, its current revision and related records. | read | `todos:read` |
| `coflow todo submit-review --id ID --revision REVISION --operation-id OPERATION_ID --body BODY` | Submit evidence to the designated reviewer. | write | `todos:read`, `todos:write` |
| `coflow todo unschedule --id ID --revision REVISION --operation-id OPERATION_ID` | Clear the task schedule. | write | `todos:read`, `todos:write` |
| `coflow todo withdraw-review --id ID --revision REVISION --operation-id OPERATION_ID` | Withdraw a pending submission. | write | `todos:read`, `todos:write` |
| `coflow update apply [--skill-dir DIRECTORY] [--json]` | Check now and install verified CLI and Skill updates. | local | — |
| `coflow update check [--skill-dir DIRECTORY] [--json]` | Compare local CLI and Skill versions with the latest stable GitHub release. | read | — |
| `coflow update sync [--skill-dir DIRECTORY] [--json]` | Register a user-level CoFlow Skill and run the daily update if due. | local | — |
| `coflow whoami` | Check your current user, space, granted scopes and access limits. | read | — |
| `coflow workspace bind --server URL --space TEAM_ID` | Remember this server and space for commands run from this directory. | local | — |
| `coflow workspace show` | Find the project, domain and member values you can use. | read | — |
| `coflow workspace unbind` | Clear the server and space selected for this directory. | local | — |

Built-in entry points: `coflow help [COMMAND]`, `coflow --help`, and `coflow --version` (alias `coflow version`).
