# Project Instructions (CLAUDE.md)

> Copy this template to the root of **your own project** as `CLAUDE.md` and replace the bracketed placeholders with your project details.

## Project Overview

- **Name:** [Your Project Name]
- **Stack:** [e.g., TypeScript, Next.js, PostgreSQL / Kotlin, Jetpack Compose]
- **Purpose:** [One-line description of what this project does]

## Commands

- **Install:** `[e.g., npm install / pnpm install]`
- **Dev:** `[e.g., npm run dev]`
- **Test:** `[e.g., npm test]`
- **Lint / Typecheck:** `[e.g., npm run lint && npm run typecheck]`
- **Build:** `[e.g., npm run build]`

## Engineering Workflow (with agent-skills)

Follow the installed `agent-skills` lifecycle rather than jumping straight to code:

- **Define:** Use `spec-driven-development` (or `interview-me` when requirements are ambiguous).
- **Plan:** Use `planning-and-task-breakdown` before multi-file changes.
- **Build:** Use `incremental-implementation` + `test-driven-development` (write failing test first).
- **Debug:** Use `debugging-and-error-recovery` for bugs and unexpected failures.
- **Review:** Use `code-review-and-quality` (and `security-and-hardening` / `accessibility-engineering` when relevant) before merging.
- **Ship:** Use `git-workflow-and-versioning` and `shipping-and-launch`.

## Project Conventions

- [Key architecture or folder rule, e.g., Keep business logic out of UI components]
- [Code style / naming rule]
- [Testing requirement, e.g., Every bug fix includes a regression test]

## Boundaries

- **Always:** Run tests and typecheck before committing.
- **Always:** Keep commits small, atomic, and focused on one logical change.
- **Never:** Commit secrets, `.env` files, or build artifacts.
- **Never:** Skip tests or silence linter/type errors without explicit approval.
