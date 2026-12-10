---
name: harness-bootstrap
description: Bootstraps a project-level AI agent harness with deterministic hooks, verification scripts, session resume state, and stack-aware rules files. Use when initializing a new repository for AI coding agents, scaffolding AGENTS.md, CLAUDE.md, CONSTRAINTS.md, PROGRESS.md, and PreToolUse or PostToolUse guard hooks together, or setting up an end-to-end agent harness for a Kotlin Android, TypeScript, Python, or Go project.
---

# Harness Bootstrap

## Overview

Prose instructions alone fail when sessions grow long. A project-level agent harness pairs short project rules with deterministic guard hooks, concrete verification commands, and a lightweight session resume file so every agent run stays on track across restarts. Use this skill once at project setup or when converting an unguarded repository into a repeatable AI engineering environment.

## When to Use

- Initializing a new repository (such as a Kotlin Android, TypeScript, Python, or Go project) for AI coding agents
- Wiring deterministic PreToolUse and PostToolUse guard hooks alongside `AGENTS.md` and `CLAUDE.md`
- Adding a `PROGRESS.md` session-state file so multi-step work resumes cleanly after `/clear` or a new session
- Auditing an existing repository to see which harness layers (rules, constraints, hooks, verify commands, resume state) are missing

When NOT to use: Tuning quality thresholds and ratchets on an existing project (use the `constraint-driven-development` skill), managing in-session context or compaction (use the `context-engineering` skill), or writing feature specs (use the `spec-driven-development` skill).

## The Five Harness Layers

Inspect the repository before creating any file and report what already exists versus what is missing:

| Layer | Artifact | Purpose |
|---|---|---|
| 1. Project rules | `AGENTS.md` (and `CLAUDE.md` pointing to it) | Stack, exact build/test/lint commands, coding conventions, boundaries |
| 2. Quality floor | `CONSTRAINTS.md` | Hard floor rules and measurable thresholds (via `constraint-driven-development` skill) |
| 3. Deterministic hooks | `hooks/harness-guard.mjs` + `.claude/settings.json` | Mechanically block secrets, deleted tests, `--no-verify`, AI commit trailers, and long dashes |
| 4. Verify commands | Stack fast/full check commands | One fast check after edits, one full check before handoff |
| 5. Session resume state | `PROGRESS.md` (or `tasks/[module]/todo.md`) | Durable handoff state across `/clear`, timeouts, and fresh sessions |

## Bootstrap Process

Follow these steps in order. Do not overwrite existing project files without confirming with the user first.

### Step 1: Detect Stack and Existing Harness

Scan the repository root for manifest and config files:

- **Kotlin / Android:** `settings.gradle.kts`, `build.gradle.kts`, `app/build.gradle.kts`, `gradle/libs.versions.toml`
- **TypeScript / Node:** `package.json`, `tsconfig.json`, `biome.json`, `eslint.config.*`
- **Python:** `pyproject.toml`, `pytest.ini`, `.ruff.toml`
- **Go:** `go.mod`, `.golangci.yml`
- **Existing harness files:** `AGENTS.md`, `CLAUDE.md`, `CONSTRAINTS.md`, `.claude/settings.json`, `.git/hooks/pre-commit`, `PROGRESS.md`

Summarize the detected stack and existing layers in five lines or fewer.

### Step 2: Generate or Update `AGENTS.md` and `CLAUDE.md`

Keep `AGENTS.md` concise (under 120 lines) and concrete. Point `CLAUDE.md` to `AGENTS.md` (or keep both in sync) so every agent reads one source of truth.

Include these four sections:
1. **Stack and architecture:** exact versions detected from manifests (do not guess versions).
2. **Verification commands:** separate fast check (runs after edits) from full check (runs before commit or handoff).
3. **Boundaries:** Always do, Ask first, Never do, plus pointer to `CONSTRAINTS.md` and `PROGRESS.md`.
4. **Skill routing notes:** map stack-specific work to the right skills (for Kotlin Android projects, explicitly point UI/lifecycle work to the `android-kotlin-engineering` skill and emulator/device verification to the `android-device-verification` skill).

**Stack verification defaults:**

| Stack | Fast check (edit loop) | Full check (before handoff) |
|---|---|---|
| Kotlin Android (Gradle) | `./gradlew testDebugUnitTest` | `./gradlew testDebugUnitTest lintDebug assembleDebug` (plus `ktlintCheck` or `detekt` if configured, and `connectedDebugAndroidTest` when emulator is attached) |
| TypeScript / Node | `npx tsc --noEmit && npm run lint` | `npm test && npm run build` |
| Python | `ruff check . && pytest -q` | `ruff check . && mypy . && pytest` |
| Go | `go vet ./... && go test ./...` | `go test -race ./...` |

### Step 3: Wire Deterministic Guard Hooks

Copy `hooks/harness-guard.mjs` from the plugin into the project's `hooks/` directory (or reference its installed path) and wire it into `.claude/settings.json`:

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "node \"${CLAUDE_PROJECT_DIR}/hooks/harness-guard.mjs\""
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [
          {
            "type": "command",
            "command": "node \"${CLAUDE_PROJECT_DIR}/hooks/harness-guard.mjs\""
          }
        ]
      }
    ]
  }
}
```

For agents outside Claude Code (Codex CLI, Antigravity, Cursor), add `node hooks/harness-guard.mjs --check-staged` to `.git/hooks/pre-commit` or the project's `check:fast` script so the same rules run everywhere.

### Step 4: Initialize `CONSTRAINTS.md` and `PROGRESS.md`

1. If `CONSTRAINTS.md` does not exist, create a floor-only starter or run the 4-question intake from the `constraint-driven-development` skill.
2. Create a lightweight `PROGRESS.md` template for cross-session resume and circuit-breaker tracking:

```markdown
# Progress

## Active task
- Goal: [current task or module]
- Branch: [git branch]
- Status: in_progress | blocked | ready_for_review

## Completed steps
- [ ] [step with verification evidence]

## Next step
- [single concrete next action]

## Failed attempts (do not repeat blindly)
- Attempt 1: [what was tried and exact error]

## Circuit breaker
- Same-error retry limit: 3 attempts, then stop and ask the user.
```

### Step 5: Smoke-Test the Harness

Never leave generated hooks or commands untested:

1. Run the project's fast verification command once and confirm exit code `0` (or record existing baseline failures).
2. Run `node hooks/harness-guard.mjs --check-staged` and confirm exit code `0` on a clean tree.
3. Verify the guard actually blocks a deliberate violation (for example a temporary file containing an em dash or fake secret pattern), then remove the temporary file.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "Writing `AGENTS.md` is enough for a harness" | Prose rules decay as context grows. Deterministic hooks enforce non-negotiable rules even when the model forgets. |
| "I will add hooks and `CONSTRAINTS.md` after building the MVP" | Early code sets the conventions the agent copies later. Bootstrapping takes five minutes and prevents days of cleanup. |
| "I do not need `PROGRESS.md` because git log shows history" | Git log only shows committed code, not half-finished steps, rejected approaches, or the exact next action after `/clear`. |
| "The hook syntax looks right, no need to test it" | A broken path or missing runtime turns a guard hook into silent theater. Always run one pass and one deliberate failure check. |

## Red Flags

- Generating `AGENTS.md` with guessed build/test commands without reading the project's Gradle, npm, or pyproject manifests
- Leaving prose rules in `AGENTS.md` with zero mechanical hooks or verify scripts wired
- Overwriting an existing `AGENTS.md`, `CLAUDE.md`, or `.claude/settings.json` without preserving current team rules
- Listing `connectedDebugAndroidTest` or browser tests as fast edit-loop checks that stall every edit
- Skipping the harness smoke test after creating hooks

## Verification

Before reporting harness bootstrap complete, confirm:

- [ ] Project stack and existing harness files were inspected from real repository manifests
- [ ] `AGENTS.md` (and `CLAUDE.md` pointer) contains exact, runnable fast and full verification commands
- [ ] `CONSTRAINTS.md` exists with at least the always-enforced floor
- [ ] Deterministic guard hook (`hooks/harness-guard.mjs`) is wired into `.claude/settings.json` or git `pre-commit`
- [ ] `PROGRESS.md` (or module task state file) exists with active task, next step, and 3-attempt circuit-breaker note
- [ ] Smoke test confirmed the guard passes on clean input and exits `2` on a deliberate violation
