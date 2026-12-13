// Runs every redesign discriminator in sequence (no parallelism — the baseline machine has 7.7 GB).
// Passes the arguments through (`--ref`, `--self-test`). Exit 1 when any tool fails.
//
// Usage (from frontend/): node tools/redesign/run-all.mjs [--ref main] [--self-test]

import { spawnSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const tools = ['freeze.mjs', 'tests-diff.mjs', 'wiring.mjs', 'parity.mjs']
const failed = []
for (const t of tools) {
  console.log(`== ${t}`)
  const r = spawnSync(process.execPath, [join(here, t), ...process.argv.slice(2)], {
    stdio: 'inherit',
  })
  if (r.status !== 0) failed.push(t)
}
console.log(failed.length ? `run-all: FAILED (${failed.join(', ')})` : 'run-all: OK')
process.exitCode = failed.length ? 1 : 0
