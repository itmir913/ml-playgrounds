# Redesign discriminators (#52)

Static checks that the redesign did not quietly lose function against `main` (`docs/open-decisions.md` 123).
Not app code and not part of `npm run ci`. Run from `frontend/`:

```
node tools/redesign/run-all.mjs [--ref main]      # exit 1 if any tool fails
node tools/redesign/run-all.mjs --self-test       # planted faults in memory; each must cry, each control stay silent
```

| Tool | Blocks (fails) | Reports only | Does not see |
|---|---|---|---|
| `freeze.mjs` | a non-screen file under `src/` changed and not in `freeze-allow.txt` (path + `# reason`) | `<script>` line-multiset diff of changed `.vue` | logic moved *into* a `.vue` script (read the report) |
| `tests-diff.mjs` | net fewer `expect(`/`it(`/`test(` lines in a file, added `.skip`/`.todo`/`return []`, fewer mutants | per-file line counts | an assertion rewritten weaker on the same line count |
| `wiring.mjs` | a handler, `v-model`, `:lock`/`:disabled`, `v-if`/`v-else-if`/`v-show`, `t()` key or `TermPopover` title/body present on the ref and gone from the screen | `NEW KEY` (owner approval), components no longer used | an item that moved to another file of the same screen (sets are per screen); handlers wired in `<script>`; renamed variables show as missing on purpose |
| `parity.mjs` | a part in a pair's `MUST_SHARE` not imported by both tabular and image panels | parts only one path imports | parts reached through children; pairs not in the table |

Each tool's `--self-test` is what proves it bites (`docs/workflow.md` §3). The guarantees above are these
self-tests, nothing more (§10). Runtime behaviour, layout and "does the button still work" are the next stage.
