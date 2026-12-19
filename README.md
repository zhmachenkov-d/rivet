# rivet
Multi-provider orchestrator for coding agents. One factory, any agent — Claude Code, Cursor, Codex. Local or cloud, driven by Jira, GitHub, CI and Slack.

## Git hooks

This repo ships hooks in `.githooks/` that block direct commits and pushes to `main`. After clone:

```sh
git config core.hooksPath .githooks
```
