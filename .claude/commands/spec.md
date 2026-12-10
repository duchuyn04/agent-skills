---
description: Start spec-driven development; write a structured specification before writing code
disable-model-invocation: true
---

Invoke the duchuyn04-agent-skills:spec-driven-development skill.

First check whether SPEC.md already exists in the project root — that decides which flow applies.

**New spec** (no SPEC.md, or the request is unrelated to what it describes): Begin by understanding what the user wants to build. Ask clarifying questions about:
1. The objective and target users
2. Core features and acceptance criteria
3. Tech stack preferences and constraints
4. Known boundaries (what to always do, ask first about, and never do)

Then generate a structured spec covering all six core areas: objective, commands, project structure, code style, testing strategy, and boundaries.

If the request bundles several independently testable capabilities, first propose a capability map (module ids, dependency direction, build order) per the skill's Phase 0 and get it approved, then spec each module in dependency order.

Save the spec as SPEC.md in the project root, run the fresh-context subagent review on the spec (and paired `api-contract.md` / fixtures if created) per the skill and house rules, fix verified issues, and confirm with the user before proceeding.

**Delta spec** (SPEC.md exists and this request is a change to what it describes): do not overwrite it; write a delta spec (e.g. SPEC-<change-slug>.md) covering only the change, per the skill's Spec Evolution section, and confirm with the user before proceeding.

## Load these skills when they apply

Only when the condition holds. Skip the rest.

- The request is vague or has several valid readings: invoke `duchuyn04-agent-skills:interview-me` first. If the idea itself is still unformed, invoke `duchuyn04-agent-skills:idea-refine`.
- The spec leans on business terms that need one agreed meaning: invoke `duchuyn04-agent-skills:domain-modeling`.
- The spec depends on a framework or library whose current behavior you are unsure of: invoke `duchuyn04-agent-skills:source-driven-development` and check the official docs before fixing requirements.
