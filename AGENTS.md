<!-- bmad:context -->
<!-- Verified 2026-12-19 against 8234ed3. Managed by bmad-project-context; edits inside this block are replaced on refresh. Keep anything you want preserved outside the markers. -->

## rivet

Rivet is a local orchestrator and control plane: its coordinator assigns work to granted agent providers, starting with Claude Code and Cursor, and does not write product code itself. There is no application source tree yet. Planning lives in `_bmad-output/`, a checkout of `rivet.specs`. The builder contract is `_bmad-output/initiative-rivet-control-plane/brief-rivet-control-plane/brief-rivet-control-plane.md`.

## Policy

- Write saved documents in English: README, specs, ADRs, files under `docs/` and `_bmad-output/`, reports, and other text artifacts stored in the repo.
- Keep code quotes, file names, identifiers, and error messages as they are.
- If a request explicitly asks for another document language, follow that request.
- After clone, run `git config core.hooksPath .githooks` — clone does not enable `.githooks/`.
- Do not commit or push directly to `main` or `master`. Create a branch and open a pull request.
- Treat `_bmad-output/` as the `rivet.specs` git checkout. Planning commits go there, not into `rivet`.
- Take product scope from `_bmad-output/initiative-rivet-control-plane/brief-rivet-control-plane/brief-rivet-control-plane.md`. `docs/brd_init.md` is retired and is not the builder contract.

## Where things are

- Builder contract: `_bmad-output/initiative-rivet-control-plane/brief-rivet-control-plane/brief-rivet-control-plane.md`
- Retired BRD: `docs/brd_init.md`
- Git hooks: `.githooks/`
- Code owners: `.github/CODEOWNERS`

## Conventions that differ from defaults

- Branch names follow Conventional Commits 1.0.0: `<type>/<description>` or `<type>/<scope>/<description>`.
- Trunk branches have no prefix: `main`, `master`, `develop`.
- Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`. Urgent production patch: `hotfix/<description>`. Release prep: `release/v1.2.0`.
- Breaking change: use type `feat` or `fix`. Omit `!` from the branch name. Mark the break in the commit message: `feat!:` or the `BREAKING CHANGE:` footer.
- Lowercase `a-z`, digits, `-`, and `.` only. Separate words with `-`. No `_`, spaces, `/` inside the description, or uppercase.
- Do not start or end with `-` or `.`; do not write `--` or `..`.
- Keep the description short and specific. Put a ticket at the start: `feat/riv-123-add-login`.
- Scope is optional and matches Conventional Commits: `fix(parser):` → `fix/parser/array-spaces`.

<!-- /bmad:context -->
