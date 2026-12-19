# rivet

Local orchestrator and control plane for developers who already run Claude Code and Cursor. The coordinator assigns work to granted agent providers, starting with Claude Code and Cursor, and does not write product code itself.

The builder contract is `_bmad-output/initiative-rivet-control-plane/brief-rivet-control-plane/brief-rivet-control-plane.md`. Planning lives in `_bmad-output/`, a checkout of `rivet.specs`.

## Git hooks

This repo ships hooks in `.githooks/` that block direct commits and pushes to `main` and `master`. After clone:

```sh
git config core.hooksPath .githooks
```
