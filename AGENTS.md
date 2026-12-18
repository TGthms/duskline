# Working on duskline

- Work on `main`. Use small, logical commits and push batches after relevant validation.
- Write comments about behavior, ownership and constraints. Keep conversational history out of code annotations.
- Use `npm run test:fast` and affected browser scenarios while editing. Use `npm run test:core` for changes spanning views. See [testing](docs/testing.md) for release and CI coverage.
- Preserve regressions for request races, missing versus zero values, timezone handling, offline updates, Back/focus/scroll restoration and notification ownership/cleanup.
- Add first-party runtime assets to the service-worker shell and keep the explicit script order aligned with the weather module table. Bump the shell cache for runtime releases and the locale cache for changed language packs.
- Edit source catalogs and run `npm run weather:i18n`. New UI copy needs translations for all 30 picker languages.
- Review intentional visual changes before updating snapshots. Use unchanged comparison tolerances.
- Report physical-device and production checks according to evidence. Browser emulation covers engine behavior; device acceptance includes VoiceOver, Home Screen lifecycle, haptics and notification receipt.

## Director workflow

The main conversation owns the user’s goals, architecture, integration, visual acceptance, commits and pushes. For substantial changes, delegate independent tasks in fresh contexts. Use the project roles in `.codex/agents/` when available. Keep simple edits in the main conversation when handoff costs more than the work.

- Give each agent a specific question or outcome, the relevant revision and files, constraints and a verification target. Send only the context needed. Assign each file to one writer at a time.
- Use `checks` for CI and log triage, `executor` for bounded changes, `reviewer` for independent regression review and `suggestor` for evidence-based design alternatives. Pick roles by need. Use Sol medium for routine work and higher reasoning for ambiguous or consequential decisions.
- Ask the reviewer to try to break the result before release. Resolve findings against the code and rendered UI. Keep ownership of release checks in the director conversation. Agents return evidence, open risks and changed paths. Only the director stages or publishes.
- At a handoff, record the last verified commit, active assignments, outstanding risks and next check in a short message. Recheck Git state and CI when resuming.
