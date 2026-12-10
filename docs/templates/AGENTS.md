# Agent Instructions (AGENTS.md)

> Copy this template to the root of **your own project** as `AGENTS.md` and replace the bracketed placeholders with your project details.

## Project Overview

- **Name:** [Your Project Name]
- **Stack:** [e.g., TypeScript, Node.js / Python, FastAPI / Kotlin, Android]
- **Architecture:** [Brief summary of main directories and module boundaries]

## Verification Commands

Run these before claiming work is complete:

- **Tests:** `[e.g., npm test / pytest / ./gradlew testDebugUnitTest]`
- **Lint:** `[e.g., npm run lint]`
- **Typecheck / Build:** `[e.g., npx tsc --noEmit && npm run build]`

## Skill Routing

When `agent-skills` is installed, invoke the matching skill before implementing:

- New feature or unclear scope -> `spec-driven-development`
- Multi-step breakdown -> `planning-and-task-breakdown`
- Implementation -> `incremental-implementation` + `test-driven-development`
- Bug or failing test -> `debugging-and-error-recovery`
- Code review -> `code-review-and-quality`
- Refactoring -> `code-simplification` or `improve-codebase-architecture`
- API / module design -> `api-and-interface-design` / `codebase-design`
- Web UI / Accessibility -> `frontend-ui-engineering` / `accessibility-engineering`
- Android / Kotlin -> `android-kotlin-engineering` + `android-device-verification`
- Commits, releases, versioning -> `git-workflow-and-versioning`

## Rules

- Make small, verifiable slices and run the relevant checks after each slice.
- Do not modify unrelated files or expand scope without asking.
- Keep secrets, credentials, and environment files out of version control.
