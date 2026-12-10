---
name: spec-driven-development
description: Creates specs before coding. Use when starting a new project, feature, or significant change and no specification exists yet. Use when drafting a PRD or requirements document with objectives and scope, or when requirements are unclear, ambiguous, or only exist as a vague idea. Use when a single requirement spans several independently testable capabilities and needs decomposing into a capability map of modules before specifying. Use when evolving a shipped spec — scoping a V1, deferring ideas to a V2 backlog, or writing a follow-up spec for a change to an existing feature.
---

# Spec-Driven Development

## Overview

Write a structured specification before writing any code. The spec is the shared source of truth between you and the human engineer: it defines what we're building, why, and how we'll know it's done. Code without a spec is guessing.

## When to Use

- Starting a new project or feature
- Requirements are ambiguous or incomplete
- The change touches multiple files or modules
- You're about to make an architectural decision
- The task would take more than 30 minutes to implement

**When NOT to use:** Single-line fixes, typo corrections, or changes where requirements are unambiguous and self-contained.

## The Gated Workflow

Spec-driven development has four phases, preceded by a scope check (Phase 0) that activates only when one request bundles several independently testable capabilities. Do not advance to the next phase until the current one is validated.

```
SPECIFY ──→ PLAN ──→ TASKS ──→ IMPLEMENT
   │          │        │          │
   ▼          ▼        ▼          ▼
 Human      Human    Human      Human
 reviews    reviews  reviews    reviews
```

### Phase 0: Scope Check

Most requests describe one capability. If this one does, skip this phase and go straight to Specify: Phase 0 exists for the exception, not the rule, and it puts no hierarchy on single-capability features.

**Detection.** Decompose before specifying when a single requirement bundles several independently testable capabilities:

- The requirement names distinct capabilities with their own consumers or data (e.g. identity, billing, notifications, reporting)
- Acceptance criteria cluster into groups that could ship and be verified separately
- One capability could be cut or replaced without rewriting the others' requirements

**Propose a capability map before writing any spec.** Small and reviewable: a module table plus a build order, not a project plan:

```markdown
# Capability Map: [Initiative Name]

| Module id | Responsibility | Depends on |
|---|---|---|
| identity | Accounts, sessions, SSO | - |
| billing | Plans, invoices, payments | identity |
| notifications | Email and webhook fan-out | identity |
| reporting | Usage dashboards | billing, notifications |

Build order: identity → billing, notifications → reporting
```

- **Stable module ids.** Kebab-case, chosen once, never renamed mid-initiative. Specs, plans, and downstream commands select work by these ids instead of guessing which spec is active.
- **Dependency direction, no cycles.** Arrows point one way. If two modules each need the other, they are one module.
- **Interfaces live at the boundary.** The map records that `billing` depends on `identity`; the contract between them belongs in the provider module's spec (see `api-and-interface-design` for designing it).

**The map is gated like every phase.** The human reviews module boundaries, dependency direction, and build order before any module spec is written. Getting the map wrong is expensive; reviewing ten lines is not.

**Then recurse per module.** Run Specify → Plan → Tasks → Implement for each module in dependency order. Each module gets its own spec, scoped to that module's objective, boundaries, and success criteria. Save the approved map under `spec/` (`spec/capability-map.md`) and each module's spec alongside it, named by module id (`spec/SPEC-identity.md`, `spec/SPEC-billing.md`): `/build` accepts specs under `spec/` or at the root, and the map is the index of what exists.

### Phase 1: Specify

Start with a high-level vision. Ask the human clarifying questions until requirements are concrete.

**Surface assumptions immediately.** Before writing any spec content, list what you're assuming:

```
ASSUMPTIONS I'M MAKING:
1. This is a web application (not native mobile)
2. Authentication uses session-based cookies (not JWT)
3. The database is PostgreSQL (based on existing Prisma schema)
4. We're targeting modern browsers only (no IE11)
→ Correct me now or I'll proceed with these.
```

Don't silently fill in ambiguous requirements. The spec's entire purpose is to surface misunderstandings *before* code gets written: assumptions are the most dangerous form of misunderstanding.

**Write a spec document covering these six core areas:**

1. **Objective**: What are we building and why? Who is the user? What does success look like?

2. **Commands**: Full executable commands with flags, not just tool names.
   ```
   Build: npm run build
   Test: npm test -- --coverage
   Lint: npm run lint -- --fix
   Dev: npm run dev
   ```

3. **Project Structure**: Where source code lives, where tests go, where docs belong.
   ```
   src/           → Application source code
   src/components → React components
   src/lib        → Shared utilities
   tests/         → Unit and integration tests
   e2e/           → End-to-end tests
   docs/          → Documentation
   ```

4. **Code Style**: One real code snippet showing your style beats three paragraphs describing it. Include naming conventions, formatting rules, and examples of good output.

5. **Testing Strategy**: What framework, where tests live, coverage expectations, which test levels for which concerns.

6. **Boundaries**: Three-tier system:
   - **Always do:** Run tests before commits, follow naming conventions, validate inputs
   - **Ask first:** Database schema changes, adding dependencies, changing CI config
   - **Never do:** Commit secrets, edit vendor directories, remove failing tests without approval

**Spec template:**

```markdown
# Spec: [Project/Feature Name] — V[N]

## Summary
[Plain-language summary for a beginner: what we build, who uses it, and how we know it works. Explain each technical term at first use. Use an everyday example.]

## Objective
[What we're building and why. User stories or acceptance criteria.]

## Tech Stack
[Framework, language, key dependencies with versions]

## Commands
[Build, test, lint, dev: full commands]

## Project Structure
[Directory layout with descriptions]

## Code Style
[Example snippet + key conventions]

## Testing Strategy
[Framework, test locations, coverage requirements, test levels]

## Boundaries
- Always: [...]
- Ask first: [...]
- Never: [...]

## API Contract
[Only when the feature has UI and backend work. Route table with permissions, plus a link to the contract file and the shared fixtures. See "Contract for UI and backend features" below.]

## Success Criteria
[How we'll know this is done: specific, testable conditions]

## Out of Scope (Deferred)
[Ideas explicitly excluded from this version — the V2 backlog. One line each: what, and why it's deferred.]

## Open Questions
[Anything unresolved that needs human input. For each one, state whether it changes a data shape or only a value.]
```

**Write the spec under the house rules.** A spec is prose, so load the `humanizer:humanizer` skill before writing it. Follow the controlled-writing rules in `references/shared/house-rules.md`: short sentences, one term per concept, numbered procedures, and no em or en dashes.

**Contract for UI and backend features.** When the feature has UI work and backend work, the spec also fixes the API contract, so the two tracks can start at the same time:

1. List every route and realtime event in the API section, with its permission.
2. Write the data shapes, error codes and proposed limits in a contract file, default `tasks/[module]/api-contract.md`.
3. Write example requests, responses and events as JSON fixtures, default `spec/fixtures/[module]/`.
4. Give every open question that only changes a value a fixed shape and an interim value, for example `null`.
5. List limits the user has not set in a "Proposed limits" section, and ask the user to approve them.

The method, the fixture format and the contract rules are in `references/shared/parallel-frontend-backend.md`.

**External spec tools:** This workflow is format-agnostic. If the project
already uses OpenSpec or another specification system, keep that system's
artifact format and storage conventions instead of creating a duplicate
`SPEC.md`. This skill owns the clarification, content, and approval gates; the
external tool owns how the approved spec is represented.

**Reframe instructions as success criteria.** When receiving vague requirements, translate them into concrete conditions:

```
REQUIREMENT: "Make the dashboard faster"

REFRAMED SUCCESS CRITERIA:
- Dashboard LCP < 2.5s on 4G connection
- Initial data load completes in < 500ms
- No layout shift during load (CLS < 0.1)
→ Are these the right targets?
```

This lets you loop, retry, and problem-solve toward a clear goal rather than guessing what "faster" means.

#### Survey current architectural patterns

Run this step for greenfield projects, major features, or stack-level architectural decisions. Skip it for small changes that stay inside an established pattern in the codebase.

1. Read existing ADRs (`docs/adr/`) and dependency manifests first so the options fit the actual stack and versions.
2. Check current recommended architecture patterns for the stack using `source-driven-development` (official framework architecture guides, current migration docs, and web platform guidance when building for the browser).
3. Compare 2 to 3 viable options, including the simplest baseline, on complexity, testability, migration cost, and fit with project constraints.
4. Record the chosen direction, rejected alternatives, and source URLs in the spec. Put unresolved architectural trade-offs in `## Open Questions`.
5. Keep the simpler or existing codebase pattern unless the newer architecture solves a concrete problem stated in the spec.

#### Fresh-context spec review

Long planning chats hide wrong assumptions and stale file names. Run a fresh-context subagent review before asking the human to approve any AI-generated spec (including capability maps and delta specs), following `references/shared/house-rules.md` (Fresh-Context Subagent Review for AI-Generated Project Docs). Skip this review only for trivial typo or formatting edits and for peripheral docs such as `README.md`.

1. Save the draft spec to its target file first. When the spec also produces `tasks/[module]/api-contract.md` and `spec/fixtures/[module]/`, include those files in the same review pass.
2. Start a fresh-context reviewer using the `doubt-driven-development` skill.
3. Pass only the draft spec (plus paired contract and fixtures, when present) and the relevant repository files, without the earlier chat history or your rationale.
4. Ask the reviewer to check the draft across four areas:
   - Codebase reality: confirm that every named file, route, symbol, and schema exists in the repository.
   - Cross-document consistency: verify that the spec, capability map, API contract, and fixtures agree on names, routes, permissions, and limits.
   - Implementation readiness: flag vague criteria, missing error paths, or unstated limits that force guesswork.
   - Design gaps: flag unhandled edge cases, permission holes, or conflicts between sections.
5. Fix verified factual errors and ambiguous wording directly in the spec (and paired contract/fixtures).
6. Move unresolved product or architecture trade-offs into `## Open Questions` for the human.
7. Stop the review loop after at most two passes or when only minor edits remain.

**Stop after writing the spec (CRITICAL).** Once the spec is saved:

1. Summarize it and list any Open Questions.
2. Ask the human to approve it or request changes.
3. **STOP YOUR TURN IMMEDIATELY.** Do NOT start Phase 2, invoke `planning-and-task-breakdown`, or write code in this turn. Planning starts only after the human approves the spec in a later turn.

### Phase 2: Plan

With the validated spec, generate a technical implementation plan:

1. Identify the major components and their dependencies
2. Determine the implementation order (what must be built first)
3. Note risks and mitigation strategies
4. Identify what can be built in parallel vs. what must be sequential
5. Define verification checkpoints between phases

> Follow `planning-and-task-breakdown` for the dependency-graph mapping and vertical-slicing mechanics behind these steps; it is the canonical source. The bullets above are a lightweight summary; if they ever diverge, `planning-and-task-breakdown` takes precedence.
>
> **Output convention:** Save the plan to `tasks/[module]/plan.md` and record the task list in the task list target defined by `planning-and-task-breakdown` (default `tasks/[module]/todo.md`; projects may designate an external tracker instead). Create `tasks/[module]/` if it does not exist, and add the module to the index in `tasks/README.md`. Downstream commands (`/build`, etc.) expect these defaults.

The plan should be reviewable: the human should be able to read it and say "yes, that's the right approach" or "no, change X."

### Phase 3: Tasks

Break the plan into discrete, implementable tasks:

- Each task should be completable in a single focused session
- Each task has explicit acceptance criteria
- Each task includes a verification step (test, build, manual check)
- Tasks are ordered by dependency, not by perceived importance
- No task should require changing more than ~5 files

> Follow `planning-and-task-breakdown` for the full task-sizing and dependency-ordering mechanics; it is the canonical source. The template below is a lightweight inline form; if they ever diverge, `planning-and-task-breakdown` takes precedence.

**Task template:**
```markdown
- [ ] Task: [Description]
  - Acceptance: [What must be true when done]
  - Verify: [How to confirm: test command, build, manual check]
  - Files: [Which files will be touched]
```

### Phase 4: Implement

Execute tasks one at a time following `skills/incremental-implementation/SKILL.md` (`incremental-implementation`) and `skills/test-driven-development/SKILL.md` (`test-driven-development`). Use `skills/context-engineering/SKILL.md` (`context-engineering`) to load the right spec sections and source files at each step rather than flooding the agent with the entire spec.

## Keeping the Spec Alive

The spec is a living document, not a one-time artifact:

- **Update when decisions change**: If you discover the data model needs to change, update the spec first, then implement.
- **Change the contract before the code**: Edit the API contract and its fixtures in the same commit, and add a line to the contract's change log. Then change the code on both sides.
- **Update when scope changes**: Features added or cut should be reflected in the spec.
- **Commit the spec**: The spec belongs in version control alongside the code.
- **Reference the spec in PRs**: Link back to the spec section that each PR implements.

## Spec Evolution: V1 Scoping and Follow-Up Changes

A spec describes one version of the work. New ideas and post-ship changes don't expand it — they queue behind it.

### Scope each version explicitly

Label the spec with the version it describes, in the title (`# Spec: Invoice Pipeline — V1`). When a shipped delta is folded back in, bump the version — the label always states which version of the system the spec describes, and makes "that's a V2 idea" an objective call rather than a judgment made mid-build.

During Specify, ideas that won't make this version go under **Out of Scope (Deferred)** — captured, not lost. This makes the V1 boundary enforceable: during implementation, anything not in the spec's requirements is out, even if it's written in the same file under Deferred. When an idea arrives mid-build, park it in the Deferred list and keep going; re-scoping happens between versions, not during one.

### Follow-up changes get a delta spec

Once a spec has shipped, a new requirement — swapping the storage engine, replacing a manual step with OCR, promoting a deferred V2 item — gets its own small spec rather than a hand-edit of the shipped one. A delta spec covers only what changes:

```markdown
# Spec Delta: [Change Name]

Status: proposed

## Objective
[The change and why. Which deferred item or new requirement this implements.]

## Current Behavior
[What exists today — link the relevant section of the original spec.]

## New Behavior
[What will be true after the change.]

## Success Criteria
[Specific, testable conditions — including what must NOT change.]

## Boundaries
[Only deltas from the original spec's boundaries; everything else inherits.]
```

Save it alongside the original (e.g. `SPEC-postgres-migration.md` next to `SPEC.md`) and run it through the same gated workflow: human review, then plan, tasks, implement. Downstream commands know this convention — `/build auto` accepts a root-level `SPEC-<change>.md` as the spec for a follow-up change and treats it as a planning artifact in its clean-baseline check. Keep one change per delta spec — that keeps each plan/build cycle small and reviewable.

After the change ships, fold the outcome into the original spec (per Keeping the Spec Alive) so it stays the source of truth for what exists, and mark the delta implemented by changing its `Status:` line to `Status: implemented`. The original spec always describes the current system; delta specs describe transitions.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "This is simple, I don't need a spec" | Simple tasks don't need *long* specs, but they still need acceptance criteria. A two-line spec is fine. |
| "I'll write the spec after I code it" | That's documentation, not specification. The spec's value is in forcing clarity *before* code. |
| "The spec will slow us down" | A 15-minute spec prevents hours of rework. Waterfall in 15 minutes beats debugging in 15 hours. |
| "Requirements will change anyway" | That's why the spec is a living document. An outdated spec is still better than no spec. |
| "The user knows what they want" | Even clear requests have implicit assumptions. The spec surfaces those assumptions. |
| "This idea is good, I'll fold it into the current spec" | Mid-build scope growth is how V1 slips. Park it under Out of Scope (Deferred) — captured without expanding the current cycle. |
| "The feature already has a spec, I'll just edit it for the change" | A shipped spec describes what exists. A delta spec keeps the change reviewable on its own; the original gets updated after the change ships, not before. |
| "It's one big feature; splitting it is overhead" | If acceptance criteria cluster into independently testable groups, a monolithic spec forces every downstream task to reason over the whole contract. A ten-line capability map is the cheap alternative. |
| "I'll decompose during planning" | Planning slices tasks within a spec. By then the oversized artifact already exists: module boundaries and dependency direction must be decided before the spec is written, not after. |
| "I just wrote the spec, so I can spot my own gaps" | Context from the discussion hides your own assumptions. A fresh-context reviewer reads only the spec and the repository to catch mismatches early. |
| "I already know the standard architecture for this stack" | Framework and platform patterns change across major versions. Check current official guidance before locking a new system into an outdated layout. |

## Red Flags

- Starting to write code without any written requirements
- Asking "should I just start building?" before clarifying what "done" means
- Implementing features not mentioned in any spec or task list
- Making architectural decisions without documenting them
- Skipping the spec because "it's obvious what to build"
- V1 requirements growing mid-implementation as new ideas get written straight into the spec
- Changing a shipped feature with no spec for the change because "the feature already has one"
- Writing the spec and starting the plan or code in the same turn
- One spec whose requirements span several independently testable capabilities
- Module boundaries or build order decided implicitly during implementation because no capability map was approved up front
- A UI and backend feature whose spec leaves response shapes to be decided during implementation
- Sending an AI-generated spec (or paired API contract) for human approval without a fresh-context review pass
- Locking a greenfield or major architectural spec into a remembered pattern without checking current official guidance for the stack

## Verification

Before proceeding to implementation, confirm:

- [ ] The spec covers all six core areas (a full spec; a delta spec covers only the areas the change affects — at minimum objective, success criteria, and boundary deltas — and inherits the rest from the original)
- [ ] The human has reviewed and approved the spec
- [ ] The turn ended after saving the spec; approval came in a later turn
- [ ] Success criteria are specific and testable
- [ ] Boundaries (Always/Ask First/Never) are defined
- [ ] The spec is saved to a file in the repository
- [ ] Ideas cut from this version are captured under Out of Scope (Deferred), not silently dropped or silently included
- [ ] If this is a change to a shipped spec, it is a delta spec referencing the original, not a rewrite of it
- [ ] If the request bundles several independently testable capabilities, a capability map (module ids, dependency direction, build order) was approved before any module spec was written
- [ ] Every module spec traces to a module id in the approved map
- [ ] The spec opens with a plain-language summary
- [ ] A feature with UI and backend work has a contract file and shared fixtures that cover every route and event
- [ ] A fresh-context reviewer checked the spec (and paired API contract/fixtures when present) for codebase reality, cross-document consistency, implementation readiness, and design gaps before human approval
- [ ] For a greenfield project or major architectural decision, current stack patterns were checked against official sources and 2 to 3 options were compared with trade-offs
