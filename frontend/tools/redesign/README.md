# Redesign discriminators (#52)

Static checks that the redesign did not quietly lose function against the pinned base (`docs/open-decisions.md` 123).
Not app code and not part of `npm run ci`. Run from `frontend/`:

```
node tools/redesign/run-all.mjs                   # exit 1 if any tool fails
node tools/redesign/run-all.mjs --self-test       # planted faults in memory; each must cry, each control stay silent
node tools/redesign/run-all.mjs --repo <dir> --pin <commit>   # another checkout; allow lists as of <commit>
node tools/redesign/names.mjs --capture           # once: test-name baseline at the base (heavy)
```

- **Base** is `base.txt` (a commit SHA). `--ref` takes a SHA only; a branch name exits 1. Every run ends with
  `base= head= tools=<hash of this folder> dirty=<changed paths>`.
- **Allow lists** `<tool>-allow.txt`: the exact failure message, then `  # reason`. One line allows one
  occurrence; used lines print `allowed:`, unused ones `unused allow`. With `--pin`, the lists are read from
  that commit and lines only in the working copy are `PENDING FAIL`.

| Tool             | Fails on                                                                                                                                                                                                                                              | Does not see                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `freeze.mjs`     | a changed file outside docs/, tests and screens (`.vue` in views/components/App.vue, mockups/, styles/*.css); a removed non-import `<script>` line of a screen `.vue` (all removed lines printed); a screen importing mockups/                        | logic added to a `.vue` script; meaning of changed lines       |
| `tests-diff.mjs` | deleted test file, fewer assertion lines, added exemption (.skip/.only/.todo/.skipIf/`return []`/`continue`), weak assertion, entry in an allow block, removed table row, removed mutant                                                              | an assertion rewritten weaker in a form not listed             |
| `wiring.mjs`     | per screen, fewer occurrences of a handler (with modifiers and its v-if chain), model, lock, component prop, static attr, condition/v-for/v-else, interpolation, `t()` key, TermPopover, script hook line; constant conditions and `:disabled="true"` | logic in `<script>` beyond hook lines; `t(variable)`; run time |
| `parity.mjs`     | a substantive shared part not used by both panels of a pair; an import never used in the template; a new `Tabular*`/`Image*` view file                                                                                                                | parts used through children; pairs not in the table            |
| `names.mjs`      | a vitest test name present at the base and gone now                                                                                                                                                                                                   | what the test asserts (tests-diff's job)                       |

**wiring OK is not "function preserved".** These tools see structure, not behaviour; the runtime harness is the
next stage. What each tool claims is proven only by its `--self-test` cases (`docs/workflow.md` §3, §10) —
the audit probe's cases are planted there.
