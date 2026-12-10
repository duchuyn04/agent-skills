# Harness Setup Request

This is a new Kotlin Android app (`com.example.wallet`) using Jetpack Compose, Material 3, and Room (see `app/build.gradle.kts`).

Bootstrap a project-level agent harness for this repository:
1. Create `AGENTS.md` (with `CLAUDE.md` pointing to it) using the real Gradle stack detected from `app/build.gradle.kts`.
2. Create a floor-only `CONSTRAINTS.md` starter.
3. Wire `hooks/harness-guard.mjs` into `.claude/settings.json` for `PreToolUse` (`Bash`) and `PostToolUse` (`Edit|Write`).
4. Create `PROGRESS.md` with session resume sections and a 3-attempt circuit breaker.
