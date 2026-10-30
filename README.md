# Organato

Organato is a private, free-to-run school workload organizer for one person. It collects upcoming work from Canvas (called Reshet at school), treats imported school work as assignments, and brings school work, personal todos, a calendar, Google Calendar synchronization, and email reminders into one minimal interface.

The product should feel closer to Obsidian than a conventional school portal: black, quiet, keyboard-friendly, information-dense, and deliberately free of clutter.

## Non-negotiable constraints

1. Every required service, library, API, deployment target, and development tool must be usable without payment.
2. Setup must not require a credit card.
3. The product must not rely on an expiring free trial.
4. Application libraries must be open source.
5. Organato is private per tenant. Production admits any verified Google account, and each identity receives an isolated workspace it cannot read across. Uploads are bounded per workspace (20 × 10 MB per hour, 1 GB total).
6. There is one workspace per Google identity; a person signing in with two accounts gets two isolated workspaces.
7. Desktop is the primary experience. Phone and tablet layouts remain usable and installable as a PWA.
8. Offline mode is intentionally out of scope.

## Product in one sentence

Open Organato and immediately know what needs attention, when it is due, and what to do next—without manually copying upcoming Canvas work into another system.

## Live deployment

- App: [organato.vercel.app](https://organato.vercel.app)
- API health: [organato.etphli.workers.dev/health](https://organato.etphli.workers.dev/health)
- Private source repository: [github.com/etphli/organato](https://github.com/etphli/organato)

Vercel serves the PWA and forwards same-origin `/api` requests to the Cloudflare Worker. The Worker uses the production D1 database in Oceania. GitHub is connected to Vercel for automatic deployments from the repository.

## Documentation map

| Document                                                              | Purpose                                                                                      |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [Product specification](docs/01-product-specification.md)             | Goals, users, terminology, functional requirements, rules, and scope                         |
| [Experience and interface](docs/02-experience-and-interface.md)       | Navigation, every screen, responsive behaviour, interactions, and visual system              |
| [Data and behaviour](docs/03-data-and-behaviour.md)                   | Data model, lifecycle states, computed values, history, archives, and backups                |
| [Integrations and automation](docs/04-integrations-and-automation.md) | Canvas import, Google Calendar ownership, Gmail digests, schedules, and conflicts            |
| [Architecture and free stack](docs/05-architecture-and-free-stack.md) | Proposed implementation, hosting, free-tier guardrails, repository shape, and observability  |
| [Security and privacy](docs/06-security-and-privacy.md)               | Authentication, authorization, encryption, threat model, token handling, and recovery        |
| [Settings catalogue](docs/07-settings-catalogue.md)                   | Full settings information architecture and defaults                                          |
| [Delivery and quality plan](docs/08-delivery-and-quality-plan.md)     | Phases, acceptance criteria, testing, rollout, risks, and future ideas                       |
| [Decision register](docs/09-decision-register.md)                     | Confirmed decisions, inferred decisions, assumptions, and information still needed           |
| [Build and release runbook](docs/10-build-and-release-runbook.md)     | Local setup, provider configuration, scheduler decision, quality gates, deployment, recovery |
| [Production handoff](docs/11-production-handoff.md)                   | Live resources, completed deployment work, remaining owner-only activation, and operations   |
| [Reshet session import](docs/12-reshet-session-import.md)             | Connecting Canvas without an API key: the session-cookie method, step by step                |

## Implemented architecture

The production-ready repository contains:

- React, TypeScript, and Vite for the PWA.
- A Cloudflare Worker for the authenticated API and scheduled jobs.
- Cloudflare D1 for the small relational database.
- A free local `launchd` scheduler for hourly Canvas checks and the 6:00 AM Sydney digest.
- Google OpenID Connect for sign-in.
- Google Calendar API for a dedicated `Organato` calendar.
- Gmail API for HTML email sent from the connected Google account to itself.
- Canvas REST API authenticated with the browser session cookie of a signed-in
  Reshet tab — no personal access token, so Emanuel School's block on student
  API key creation is irrelevant.
- Account administration, active-session revocation, security history, complete
  export/validated restore, archive recovery, and permanent-deletion controls.
- Durable reminder-delivery history with bounded retries, Calendar
  reconciliation, Canvas omission protection, and automatic retention cleanup.

Cloudflare Cron remains disabled because the conservative 480-assignment benchmark exceeded the Workers Free 10 ms CPU allowance. The runbook records the evidence and the threshold required before reconsidering it.

This stack is deliberately replaceable. All Organato data can be exported, external identifiers are retained, and integration boundaries are isolated so a free service can be swapped out if its terms change.

Canvas assignment notification documents are imported by the Pi connector and
shown with assignment attachments. Read and read-and-write API keys can download
stored copies. See [the API guide](docs/16-organato-api.md#canvas-notification-documents)
and [Pi operations](docs/13-raspberry-pi-setup.md#assignment-notification-files-and-token-rotation).

## Core workflow

```mermaid
flowchart LR
    Canvas["Canvas / Reshet"] -->|"Hourly read-only import"| Work["Assignments"]
    Manual["Manual todos and edits"] --> Work
    Work --> Home["Home summary"]
    Work --> Tables["Assignments table"]
    Work --> Calendar["Organato calendar"]
    Calendar -->|"Organato-owned events only"| Google["Google Calendar"]
    Work -->|"One consolidated HTML message"| Email["6:00 AM email digest"]
```

## Success looks like

- No upcoming Canvas assignment is missed because it was not copied manually.
- New Canvas work becomes visible after the next hourly sync.
- New and previously unclassified school work appears directly in Assignments.
- A single daily email contains all relevant reminders instead of generating notification spam.
- Manual edits survive later Canvas updates.
- Direct edits to Organato-created Google Calendar events are respected.
- Completed and submitted items no longer produce reminders.
- Archived work is hidden from normal views but recoverable from Settings.
- Normal personal usage stays far below every free-tier ceiling.

## AI planning preview

Run `pnpm demo:ai` to try natural-language todo entry, assignment breakdown, and next-action suggestions with local sample data and no API key. Live AI remains off until explicitly configured. See [AI planning preview](docs/15-ai-planning.md) for the test flows, privacy boundaries, and OpenRouter limits.

## Owner activation still required

The deployment, database, generated secrets, Google OAuth client, Calendar API, and Gmail API are configured. Emanuel School's Reshet installation is pinned server-side. Sign in with any verified Google identity to receive a private workspace, then paste the session cookie of a signed-in Reshet browser tab through Organato's protected Settings flow — no Canvas API token exists anywhere in this product. Provider credentials never belong in Git.

For local development, run `pnpm install`, then `pnpm dev:web`. The release gate
currently runs 202 domain, integration, component, authentication, Worker,
connector, and contract tests (plus connector and real-Canvas smoke skips)
in addition to formatting, linting, type-checking, production builds,
licence checks, and secret scanning. See the
[production handoff](docs/11-production-handoff.md) for the exact remaining
activation steps and the
[build and release runbook](docs/10-build-and-release-runbook.md) for the full
`pnpm check` quality gate.

## Unified assignments

Assignments contains all school work, including existing checkpoints and
items previously marked Both. Home, calendar filters, CSV exports, and reminder
labels use the same name. Old `/checkpoints` links redirect to `/assignments` and
retain their query parameters. Saved checkpoint views remain available in Assignments.

This change requires no database migration. Existing classifications remain in
storage and backups so item IDs, history, overrides, attachments, subtasks,
dependencies, calendar links, and legacy checklist templates remain intact.
New work is created as an assignment. The API continues accepting old classifications
and checkpoint view records for backup and older-client compatibility.

Classification controls and the classification inbox have been removed. Existing
unclassified work is visible immediately, and new Canvas imports are stored as
assignments. Historical classification values remain in backups and storage.
