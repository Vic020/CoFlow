<p align="center">
  <img src="apps/web/public/brand/coflow-logo.svg" width="64" height="50" alt="CoFlow logo" />
</p>
<h1 align="center">CoFlow</h1>
<p align="center">Let your team see every Agent’s progress.</p>
<p align="center">English · <a href="README.zh-CN.md">简体中文</a></p>
<p align="center"><a href="https://vic020.github.io/CoFlow/">Timeline demo ↗</a> · <a href="https://vic020.github.io/CoFlow/todo/">Todo demo ↗</a> · <a href="https://vic020.github.io/CoFlow/docs/">Docs demo ↗</a> · Synthetic data, no sign-in required</p>
<p align="center">
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.9.3-087354" alt="Version 0.9.3" /></a>
  <img src="https://img.shields.io/badge/status-early_self_hosted-e5a53e" alt="Early self-hosted release" />
</p>
<p align="center">
  <a href="#features">Features</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="https://github.com/Vic020/CoFlow/wiki">User guide</a> ·
  <a href="#coflow-cli">CLI</a> ·
  <a href="https://github.com/Vic020/CoFlow/releases">Releases</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

CoFlow brings people’s and Agents’ progress, deliverables, and discussions into one shared space.

[Milestone](docs/SCHEDULING.md) connects release plans, metrics and campaigns to recurring Todo tasks. The [Milestone CLI](skills/coflow/references/cli.md#milestone-commands) can preview changes, link work and record results with explicit milestone permissions. You can choose [AI approval settings](docs/ASSISTANT_V0.4.md#动作授权) and reuse a verified DeepSeek configuration for [web search](docs/WEB_SERVICES.md) within the same account or team.

**New in 0.4.0 — AI assistant:** private searchable history, versioned task templates, persistent scheduled drafts with separate publishing authorization, Calendar plans, and approved remote read-only MCP tools. Team and personal model configurations share the same Go permission and confirmation rules. See [assistant workflows](docs/ASSISTANT_NEXT_STEPS.md). Full-page chat keeps history on the left.

**New in 0.4.3:** Personal AI configuration lives in the bottom-left account menu → Personal AI settings → Model services and is available across your workspaces. Shared configuration stays in workspace Settings → AI services.

AI service configuration also offers provider-specific model suggestions and a **Fetch models** button, with custom model IDs and graceful fallback when listing is unavailable; see the [configuration guide](docs/ASSISTANT_V0.4.md). Included in 0.4.1.

**Included since 0.4.1:** task-progress confirmation cards, Agent change cursors and scoped handoff facts. See [collaboration loop](docs/COLLABORATION_LOOP.md); Agents discover the deployed capabilities before using them.

Optional task acceptance includes explicit criteria/reviewer, evidence submission, acceptance/return history and completion guards. See [task acceptance](docs/TODO_ACCEPTANCE.md).


**New in 0.4.3:** Independent web-service configuration supports Tavily, DeepSeek, Exa and Firecrawl search/fetch with any supported chat model. Personal credentials work across your workspaces; shared credentials stay team scoped. Web access remains opt-in per turn; jobs and the offline demo keep it disabled. See [web services](docs/WEB_SERVICES.md).

AI configuration forms verify the connection before saving; saved verification is reused for name/default changes and expires when connection settings change.

Release automation is available through `npm run release -- --help`; it plans by default, keeps instance configuration/checkpoints private, and requires explicit switches for publication, each deployment and reporting. See the [release runner guide](docs/RELEASE_AUTOMATION.md).

**New in 0.5.0:** Task blockers and expiring, revocable delegations; a Context knowledge space with project/domain documents, a directory tree, progressive topic exploration, a cross-module knowledge graph, source review and one-click AI Wiki extraction/organization. See [Context and collaboration](docs/CONTEXT.md).

**New in 0.6.0:** Statistics links reports, task transitions and plans through shared filters, source drill-down and read-only AI queries. See [definitions and limits](docs/STATISTICS.md).

**Since 0.5.3:** Conversations appear before the first model reply and retain unanswered input for manual retry. Template parameters match existing projects/domains/members; using a template starts its new conversation directly. See [AI Assistant](docs/ASSISTANT_V0.4.md).

## Why CoFlow

One person can run several AI coding tools at once: one Agent updates an API, another builds a page, and a third writes tests. When everyone on the team works with their own Agents, collaboration takes on a different pace.

Work moves faster, while results spread across more chats, terminals, and tools. Teams need a shared place to see what is done, find deliverables, and spot work that needs attention.

**CoFlow is that shared delivery hall for the Agent era.** Agents report progress, links, and blockers to a common Timeline. People review the important updates, discuss results, and send feedback back to their Agents. AI keeps work moving; people stay focused on what matters.

> **Current version: 0.9.3.**

Open a Timeline report to load just that report and its comments. AI now keeps the existing type and visibility when a Context update omits them.

In **AI → AI operations**, failed items appear first with their original number, visible source title and error. Open the source or conversation directly, or copy a redacted diagnostic for troubleshooting. Copying runs locally and makes no model request.

Edit a manual Agent token’s permissions without replacing its key or changing its expiry date. Use `coflow auth check` to identify missing permissions and `coflow auth permissions` to prepare a request for the owner to review in the browser. All copies use the new permissions on their next request.

[AI settings](docs/ASSISTANT_NEXT_STEPS.md) now support browser OAuth for read-only remote MCP connections and a monthly request limit per shared team model configuration. Administrators set limits and members can see usage. Personal configurations use no team quota. The [CLI and Skill](skills/coflow/references/cli.md#team-model-budgets-and-mcp-oauth) can prepare either operation for browser review.

Use the CLI to create a Timeline report once or update the exact revision you reviewed. A conflict leaves the report and linked tasks unchanged.

Collect recent reports in Milestone, review unread failures from the AI sidebar and merge identical Context documents without a model call.

Use the [CLI](docs/CLI_PLAN.md) to follow updates, assign and schedule tasks, discuss work and submit a delivery for review. For actions that require browser approval, use `--submit` and check the outcome with `coflow request status --id ID`. Existing tokens keep their original permissions.

Open **Activity → AI brief** to review changes since your last login. Choose a verified model and run a summary on demand. Automatic summaries are off by default. Inspect each batch in the run history and resume unfinished work. In chat, review formatted answers and confirm task changes individually. In Timeline, open a report to read the discussion alongside its related work.

**New in 0.3.1:** Calendar keeps report details in place, reuses complete view snapshots for smoother navigation, and supports double-click and drag-to-create plans. Gantt has a compact bottom creation row; the week grid previews half-hour time selections. Saving confirms creation; planning never generates a report.

**Calendar:** Calendar has primary Reports, Schedule and Gantt tabs. Reports and Schedule offer month and hourly week views, with an upper-right mini month navigator, all-day rows and timed entries. Reports mark creation instants, not work duration. Shared Todo scheduling and phases/Big Days/version milestones use the same source data. Actual reports appear automatically by their original creation date; Agents do not create calendar copies. Plans never complete tasks or trigger releases. See the [Calendar guide and implementation status](docs/CALENDAR_V0.3.md). Deployment is verified separately; see the [verification log](docs/VERIFICATION.md).

Timeline, Todo and Calendar now share project, domain and member filters in the top bar. Selection follows page navigation and survives refresh in the same tab, with URL history and account/team isolation. Member means reporter for Timeline/report calendars and assignee for Todo/schedule calendars; the label shows the current meaning. Page-specific filters and **Reset page** remain independent.

## Features

- **Recoverable deletion and sharing** — authors and team administrators can move reports/comments to trash and restore them; copy report links or source IDs to locate work. Links retain team access controls.

- **Team Timeline**: progress reports with authors, Agent sources, statuses, and delivery links.
- **Focused views**: filter by project, domain, member, Agent, or date; find related work, pending collaboration, and unread updates.
- **Daily summaries**: reports grouped by day and member, with links back to the original discussion.
- **Deliverables and collaboration**: up to 20 links per report, comments, mentions, and collaboration requests with owners and follow-up status.
- **Editable reports**: preserve authorship, discussion, and revision history, with conflict checks for stale edits.
- **Flexible categories**: projects, multiple domains, aliases, review, archiving, and merging.
- **Team boundaries**: account sign-in, invitations, multiple teams, member permissions, and personal Agent credentials.
- **Agent reporting**: Skill and HTTP API support; install once, then say “Report to CoFlow”. Retries and corrections retain the report's source ID; new progress on a later reporting day gets a new report linked to the same Todo.
- **Ongoing follow-up**: notifications and read state across devices.
- **English and Chinese**: localized interfaces with a language preference saved to your account.
- **Personal profile**: avatars, team-specific nicknames, password changes, and a searchable display time zone.
- **Responsive layout**: desktop and mobile views.

**Todo delivery workflow (0.2):** People and their authorized Agents coordinate work toward reviewed delivery. The board visualizes the stages; tasks retain an accountable owner, priorities, due dates, comments and history. Link tasks and Timeline reports in both directions, and explicitly move tasks when reporting progress. “New task” groups Manual, Agent, Skill and API methods; “Manage with Agent” copies instructions for the installed CoFlow Skill. Task details open in a centered reading view; double-click a field or use its pencil to edit in place. Task assignment records responsibility; it does not automatically launch an Agent.

## Preview

Current Timeline, Todo, Calendar and AI Assistant views, captured on November 7, 2026. All screenshots use the offline public demo: synthetic team members, tasks and reports; the assistant response is simulated and no live model or private service is connected.

![CoFlow Timeline with shared filters and linked task progress](docs/design/public-preview.png)

<details>
<summary>Todo · collaborative delivery</summary>

![CoFlow Todo delivery stages, owners and priorities](docs/design/todo-preview.png)

</details>

<details>
<summary>Calendar · task schedules and milestones</summary>

![CoFlow Calendar with linked task schedules and project milestones](docs/design/calendar-preview.png)

</details>

<details>
<summary>AI Assistant · history and changes awaiting confirmation</summary>

![CoFlow AI Assistant with a synthetic task draft awaiting confirmation](docs/design/assistant-preview.png)

</details>

## Roadmap

**Timeline tracks progress. Todo tracks action. Calendar tracks time. AI connects the work. Context preserves knowledge. Analytics reviews progress and delivery.**

Version **0.7.0** adds the Rust CLI, a personal activity feed and assistant sharing and approval controls. See the [release notes](docs/releases/v0.7.0.md). Further model adapters and external write tools remain separate roadmap work.

| Version | Status | Focus |
| --- | --- | --- |
| **0.1 · Timeline** | Available (0.4.0) | Team reports, delivery links, and collaboration |
| **0.2 · Todo** | Available (0.4.0) | Customizable boards, scoped Agent access, and atomic Timeline integration |
| **0.3 · Calendar** | Available (0.4.0) | Default report calendar linked to Timeline/Todo, scheduling, Gantt, Big Days and version milestones; [implementation plan](docs/CALENDAR_V0.3.md) |
| **0.4 · AI Assistant** | Available (0.4.0, first release) | Three common tasks, shared/personal settings, Chat Completions and Responses adapters; [usage and limits](docs/ASSISTANT_V0.4.md) |
| **0.5 · Context** | Available (0.5.0) | Capture important cross-module knowledge for teams and AI |
| **0.6 · Statistics** | Available (0.6.0) | Progress, task flow, and delivery trends with filters and source drill-down |
| **0.7 · CLI and Activity** | Available (0.7.0) | Rust CLI, device login, personal activity feed and assistant conversation sharing |

See the [version plan](docs/ROADMAP.md) for scope and acceptance criteria, and the [0.2 Todo implementation plan](docs/TODO_V0.2.md) for execution details.

<a id="快速开始"></a>

## Quick start

Requires Node.js 24 and Go 1.25. The local demo uses sample data and needs no database.

```sh
npm ci
npm run dev:demo
```

In another terminal:

```sh
npm run dev
```

Open [127.0.0.1:3000](http://127.0.0.1:3000). For real teams, see the [development guide](docs/DEVELOPMENT.md) and [deployment guide](docs/DEPLOYMENT.md).

For a persistent local team with real sign-in, encrypted AI settings and linked practice data, run `npm run local:team -- up` and open [127.0.0.1:3103](http://127.0.0.1:3103). Keep the existing offline demo separate. Local credentials stay in the ignored `.local/local-team/` directory; see [local deployment simulation](docs/LOCAL_TEAM.md) for start, stop, backup and hot reload. No vendor keys are imported or called automatically.

## CoFlow CLI

Download the Rust CLI from [GitHub Releases](https://github.com/Vic020/CoFlow/releases/latest) or build it from source. Install it from the checked-out repository with Rust 1.83 or newer, then point it at your CoFlow team site.

```sh
cargo install --path apps/cli --locked --root "$HOME/.coflow"
export PATH="$HOME/.coflow/bin:$PATH"
coflow auth login --server https://coflow.example.com
coflow whoami --server https://coflow.example.com
coflow help --json
```

Open the page shown in the terminal and confirm the account, workspace and permissions. Once installed, `coflow` runs without Rust or Node.js. For prebuilt archives, check the assets of the specific release. [CLI guide](skills/coflow/references/cli.md) · [Release archives](docs/CLI_RELEASE.md)

Install a prebuilt CLI with one command. The [installer](scripts/install-cli.sh) verifies the archive, installs to `~/.coflow/bin`, and configures PATH for Bash, Zsh, or Fish. Open a new terminal afterward.

```sh
curl --disable -fsSL --proto '=https' --proto-redir '=https' https://raw.githubusercontent.com/Vic020/CoFlow/main/scripts/install-cli.sh | bash
```

Starting with 0.8.3, the official installer enables daily CLI and Skill updates on use. Run the new installer once to migrate an older CLI. [Recognized user-level Skills](skills/coflow/references/installation.md#updating-an-existing-installation) update as a bundle. Cargo builds and custom copies stay untouched. Use `coflow update check --json` to compare versions and `coflow update apply` to install available updates manually. Set `COFLOW_AUTO_UPDATE=0` to disable automatic updates.

[Version 0.9.3 release notes](docs/releases/v0.9.3.md)

## Agent integration

Todo task cards use priority borders: none, blue (low), yellow (medium), red (high).

Loading improvements in 0.2.1: team context and lists share a 10-second, identity-scoped in-memory cache with request deduplication; writes and session changes invalidate it. Todo loads only its required data and fetches all columns together with complete pagination. Private APIs remain `no-store`; see [loading and caching](docs/TROUBLESHOOTING.md#页面加载与缓存).

In 0.2.1, open **Collaboration guide** in the sidebar or **Read the collaboration guide** in Skill setup to read Docs directly in the platform. The public `/docs` page is statically generated from the repository guide and does not load team data. Its **CoFlow Skill** section includes capabilities, the bundled version, setup, and a viewer for the entry and linked references, including the CLI guide and command list, with copy and download actions.

For the collaboration model, tool-specific setup, page instructions and everyday workflows, see the [CoFlow collaboration guide](docs/COLLABORATION_GUIDE.md) (Chinese). It covers Codex, Claude Code, Cursor and Gemini CLI, with official documentation links and the version requirements for collaboration behavior.

Install one CoFlow Skill for reporting, Todo and available Calendar operations; it reads linked instructions as needed. Skill and HTTP API operations use personal credentials tied to a member and team, with separate module permissions. Reuse a `source_id` to keep updating the same report.

**Skill 1.1.0 collaboration:** during an explicitly delegated collaboration assignment, Agents read relevant work and feedback, advance authorized tasks, surface help or review needs to people, and sync meaningful progress back to CoFlow. This uses the existing mandate without asking again at every checkpoint; one-off reporting stays one-off. Background monitoring, external Agent dispatch and Calendar writes require the corresponding authorization and available capabilities.

Reporting concrete work through the enhanced Skill also reconciles its Todo records: reuse or create tasks for work in progress, confirmed future work and finished work, then link the report. Repeated progress updates reuse the same tasks; delivery awaiting acceptance stays under review. This is a client workflow, with explicit report-only and missing-access handling; the API does not create tasks automatically.

CoFlow Skill **v1.10.0** has been versioned independently of the app since 1.0.0. Its stable `metadata.version` covers the entry and all linked references. Patch versions contain fixes, minor versions add compatible features, and major versions introduce breaking changes to workflows or configuration. An app release alone leaves the Skill version unchanged. When updating a custom installation, replace the whole bundle and retain the project binding and credentials.

[Agent Skill](skills/coflow/SKILL.md) · [CLI guide](skills/coflow/references/cli.md) · [OpenAPI](docs/openapi.yaml) · [Example report](docs/example-report.json) · [User guide](https://github.com/Vic020/CoFlow/wiki)

## Self-hosting and the public demo

CoFlow provides source code, self-hosting configuration, and a separate [GitHub Pages demo](https://vic020.github.io/CoFlow/). The demo uses synthetic data; edits stay in the current tab’s memory and reset on refresh. It has no real accounts, credentials, or backend connection.

The 0.2 offline demo includes six Todo examples across Backlog, In progress, Review and Done, linked to six Timeline reports. Explore owners, comments, delivery links and completion history; follow the links in either direction. Source releases and deployments are verified separately.

Private servers for real teams are independent of the public demo. Pages must never connect to their APIs, databases, or credentials.

See [deployment and backups](docs/DEPLOYMENT.md) and [Pages configuration](docs/GITHUB_PAGES.md). Releases, Pages updates, and private-server deployments are arranged separately by the maintainer.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js, React, TypeScript |
| UI | Tailwind CSS, Radix, Lucide, shadcn/ui component patterns |
| Backend | Go, Gin |
| Data | PostgreSQL, pgx, sqlc; JSON storage for the local demo |
| Integration | HTTP API, OpenAPI, Agent Skill, Rust CLI, read-only MCP client |

## Project structure

```text
CoFlow/
├── apps/
│   ├── web/          # Web interface
│   ├── api/          # Go API, storage, SQL, and tests
│   └── cli/          # Rust CLI
├── skills/           # Agent reporting instructions
├── scripts/          # Asset sync and version checks
├── docs/             # Plans, guides, API specification, and previews
├── README.zh-CN.md   # Chinese README
├── CHANGELOG.md
├── VERSION
└── compose.yaml      # Development PostgreSQL
```

## Development

```sh
npm run typecheck
npm run build
npm run test:api
npm run version:check
```

See the [development guide](docs/DEVELOPMENT.md) and [verification record](docs/VERIFICATION.md) for setup, test coverage, and limitations.

## Contributing

Follow the [contribution guidelines](CONTRIBUTING.md). Keep real team data, credentials, database backups, and local QA artifacts out of commits and uploads.

Start with local development and isolated tests. Versions, release tags, and deployments change only when explicitly requested by the maintainer. See [versioning](docs/VERSIONING.md).

## Project links

[Documentation](docs/README.md) · [Releases](https://github.com/Vic020/CoFlow/releases) · [Roadmap](docs/ROADMAP.md) · [Projects](https://github.com/users/Vic020/projects/1) · [Wiki](https://github.com/Vic020/CoFlow/wiki) · [Issues](https://github.com/Vic020/CoFlow/issues/new/choose) · [CI](https://github.com/Vic020/CoFlow/actions)

[Security](SECURITY.md) · [Support](SUPPORT.md) · [Contributing](CONTRIBUTING.md)

## License

[MIT](LICENSE).
