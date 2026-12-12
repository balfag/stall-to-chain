// Копирует транскрипт сессии Claude Code (.jsonl) в docs/ai-history/ с вычисткой личных данных.
//
//   node scripts/export-ai-history.mjs              — самая свежая сессия этого проекта
//   node scripts/export-ai-history.mjs <sessionId>  — конкретная сессия
//   --keep-images                                   — не вырезать картинки (скриншоты в base64)
//
// Транскрипты лежат в ~/.claude/projects/<путь проекта, где не буквы/цифры заменены на «-»>/<id>.jsonl
// Что вычищается: e-mail (кроме служебных noreply@anthropic.com и example.com), имя пользователя ОС
// в путях, GitHub-токены и ключи вида sk-…/gh?_…. Картинки по умолчанию заменяются заглушкой —
// иначе файл весит мегабайты. Перед отправкой всё равно просмотрите результат.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { basename, join, resolve } from 'node:path'

const args = process.argv.slice(2)
const keepImages = args.includes('--keep-images')
const sessionArg = args.find((a) => !a.startsWith('--'))

const projectRoot = resolve(import.meta.dirname, '..')
const encoded = projectRoot.replace(/[^A-Za-z0-9]/g, '-')
const dir = join(homedir(), '.claude', 'projects', encoded)
if (!existsSync(dir)) {
  console.error(`Не найдена папка транскриптов: ${dir}`)
  process.exit(1)
}

let file
if (sessionArg) {
  file = join(dir, sessionArg.endsWith('.jsonl') ? sessionArg : `${sessionArg}.jsonl`)
  if (!existsSync(file)) {
    console.error(`Нет файла сессии: ${file}`)
    process.exit(1)
  }
} else {
  const all = readdirSync(dir)
    .filter((f) => f.endsWith('.jsonl'))
    .map((f) => ({ f: join(dir, f), t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)
  if (!all.length) {
    console.error(`В ${dir} нет .jsonl`)
    process.exit(1)
  }
  file = all[0].f
}

const user = userInfo().username
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const counts = { email: 0, user: 0, token: 0, images: 0 }
const ALLOWED_EMAIL = /(@anthropic\.com|@example\.(com|org))$/i

/** Части адресов до @ — вычищаются и отдельно (например, если адрес встречается в обрывке команды) */
let localParts = []

function redactString(s) {
  for (const lp of localParts) {
    s = s.replace(new RegExp(esc(lp), 'gi'), () => {
      counts.email++
      return '<email>'
    })
  }
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (m) => {
    if (ALLOWED_EMAIL.test(m)) return m
    counts.email++
    return '<email>'
  })
  s = s.replace(/\b(gh[opsur]_[A-Za-z0-9*]{10,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9-_]{20,})/g, () => {
    counts.token++
    return '<token>'
  })
  if (user && user.length > 2) {
    s = s.replace(new RegExp(esc(user), 'gi'), () => {
      counts.user++
      return '<user>'
    })
  }
  return s
}

function walk(v) {
  if (typeof v === 'string') return redactString(v)
  if (Array.isArray(v)) return v.map(walk)
  if (v && typeof v === 'object') {
    // блок-картинка {type:'image', source:{type:'base64', data:'…'}}
    if (!keepImages && v.type === 'image' && v.source?.data) {
      counts.images++
      return { type: 'text', text: '[изображение вырезано при экспорте]' }
    }
    const out = {}
    for (const [k, val] of Object.entries(v)) {
      // base64 картинок в результатах инструментов (toolUseResult.file.base64 и т.п.)
      if (!keepImages && k === 'base64' && typeof val === 'string' && val.length > 1000) {
        counts.images++
        out[k] = '[изображение вырезано при экспорте]'
        continue
      }
      out[redactString(k)] = walk(val)
    }
    return out
  }
  return v
}

const raw = readFileSync(file, 'utf8')
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g
localParts = [...new Set((raw.match(EMAIL) ?? []).filter((m) => !ALLOWED_EMAIL.test(m)).map((m) => m.split('@')[0]))]
  .filter((lp) => lp.length >= 5)
  .flatMap((lp) => [lp, lp.replace(/\d+$/, ''), lp.match(/^[A-Za-z]+/)?.[0] ?? '']) // и обрывки: без цифр, буквенный префикс
  .filter((lp) => lp.length >= 5)
  .sort((a, b) => b.length - a.length)
const lines = raw.split('\n')
const out = []
let bad = 0
for (const line of lines) {
  if (!line.trim()) continue
  try {
    out.push(JSON.stringify(walk(JSON.parse(line))))
  } catch {
    bad++
    out.push(redactString(line))
  }
}

const target = join(projectRoot, 'docs', 'ai-history')
mkdirSync(target, { recursive: true })
const id = basename(file, '.jsonl')
const dest = join(target, `session-${id}.jsonl`)
writeFileSync(dest, out.join('\n') + '\n')

const kb = (n) => `${(n / 1024).toFixed(0)} КБ`
console.log(`Сессия:   ${id}`)
console.log(`Записей:  ${out.length}${bad ? ` (не JSON: ${bad})` : ''}`)
console.log(`Размер:   ${kb(statSync(file).size)} → ${kb(statSync(dest).size)}`)
console.log(`Вычищено: e-mail ${counts.email}, имя пользователя ${counts.user}, токены ${counts.token}, картинки ${counts.images}`)
console.log(`Файл:     ${dest}`)
