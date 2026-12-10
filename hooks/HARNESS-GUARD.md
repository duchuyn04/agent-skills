# Harness guard hook

Deterministic enforcement hook for AI coding agents. Runs on Node.js across Windows, macOS, and Linux with zero external dependencies.

## What it enforces

1. Blocks hardcoded secret patterns (AWS keys, GitHub tokens, private keys, API keys) in edited or staged files without printing the matched secret value.
2. Blocks em dashes (U+2014) and en dashes (U+2013) in edited files, staged diffs, and commit messages.
3. Blocks `git commit --no-verify` (`-n`) so agents cannot bypass pre-commit checks.
4. Blocks AI attribution lines (`Co-Authored-By: Claude`, `Generated with Claude Code`) in commit commands.
5. Blocks staged deletion of test files (`*.test.*`, `*.spec.*`, `*Test.kt`, `*Test.java`, `test_*.py`, `*_test.go`).

Violations exit with code `2`, which blocks the action in Claude Code and feeds the exact rule and file location back to the agent.

## Setup in Claude Code

Add these hooks to `.claude/settings.json` in your project:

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

## Standalone and git pre-commit usage

Run the same script outside Claude Code (in CI, Codex CLI, Antigravity, or `.git/hooks/pre-commit`):

```bash
# Check staged git changes before committing
node hooks/harness-guard.mjs --check-staged

# Check a single file
node hooks/harness-guard.mjs --check-file path/to/file.md
```

## Opt-out flags

Use environment variables when a specific project intentionally relaxes one rule:

- `HARNESS_ALLOW_DASHES=1`: allow em and en dashes in prose or commit messages.
- `HARNESS_ALLOW_NO_VERIFY=1`: allow `git commit --no-verify`.
- `HARNESS_ALLOW_DELETE_TESTS=1`: allow committing intentional test file deletions.
