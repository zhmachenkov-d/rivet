# rivet

Local orchestrator and control plane for developers who already run Claude Code and Cursor. The coordinator assigns work to granted agent providers, starting with Claude Code and Cursor, and does not write product code itself.

The builder contract is `_bmad-output/initiative-rivet-control-plane/brief-rivet-control-plane/brief-rivet-control-plane.md`. Planning lives in `_bmad-output/`, a checkout of `rivet.specs`.

## Application

```sh
npm install
npm test
npm run dev
npm run cli -- project create <path> --grant claude-code
```

Electron owns SQLite. The CLI attaches to that process over a local socket. Plugin processes are pinned to Python 3.14.11.

## Git hooks

This repo ships hooks in `.githooks/` that block direct commits and pushes to `main` and `master`. After clone:

```sh
git config core.hooksPath .githooks
```
