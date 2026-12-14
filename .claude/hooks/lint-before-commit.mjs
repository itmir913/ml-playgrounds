// PreToolUse 훅: `git commit` 앞에서 `npm run lint`(자동 수정)를 돌린다.
// lint가 파일을 고쳤거나 실패하면 커밋을 막는다(exit 2). 다시 스테이징은 하지 않는다 —
// 스테이징 경로는 커밋하는 쪽이 명시한다(CLAUDE.md §4 커밋).
import { execSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const input = JSON.parse(readFileSync(0, 'utf8') || '{}')
const cmd = String(input?.tool_input?.command ?? '')
if (!/\bgit\b[^\n|;&]*\bcommit\b/.test(cmd)) process.exit(0)

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd()
const git = (args) => execSync(`git ${args}`, { cwd: root, encoding: 'utf8' })

function snapshot() {
  const map = new Map()
  for (const line of git('status --porcelain --untracked-files=all').split('\n')) {
    if (!line.trim()) continue
    const file = line.slice(3).replace(/^.* -> /, '').replace(/^"|"$/g, '')
    const abs = join(root, file)
    map.set(file, existsSync(abs) ? createHash('sha1').update(readFileSync(abs)).digest('hex') : 'gone')
  }
  return map
}

const before = snapshot()
const run = spawnSync('npm run lint', { cwd: join(root, 'frontend'), shell: true, encoding: 'utf8' })
if (run.status !== 0) {
  const tail = `${run.stdout ?? ''}\n${run.stderr ?? ''}`.trim().split('\n').slice(-30).join('\n')
  process.stderr.write(`커밋 전 lint가 실패했습니다. 고친 뒤 다시 커밋하세요.\n${tail}\n`)
  process.exit(2)
}
const after = snapshot()
const changed = [...after].filter(([f, h]) => before.get(f) !== h).map(([f]) => f)
if (changed.length > 0) {
  process.stderr.write(
    `커밋 전 lint가 파일을 고쳤습니다. 커밋에 넣을 파일이면 경로를 명시해 다시 스테이징한 뒤 커밋하세요:\n${changed.map((f) => `  ${f}`).join('\n')}\n`,
  )
  process.exit(2)
}
process.exit(0)
