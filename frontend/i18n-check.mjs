// Lists strings passed to t() / N_() in src/ that a locale does not translate yet; exits 1 if any are missing.
// `node i18n-check.mjs --dump` prints the missing English strings as JSON (for translators).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
const keys = new Set()
for (const f of walk('src').filter((f) => /\.tsx?$/.test(f) && !f.includes('locales'))) {
  const re = /(?<![\w.])(?:t|N_)\(\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/g
  for (const m of readFileSync(f, 'utf8').matchAll(re)) keys.add(Function(`return ${m[1]}`)())
}
const missingKeys = new Set()
const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join()
for (const file of readdirSync('src/locales').filter((f) => f.endsWith('.ts'))) {
  const catalog = readFileSync(join('src/locales', file), 'utf8')
  const have = new Set()
  for (const [, key, value] of catalog.matchAll(/^\s*("(?:[^"\\]|\\.)*"):\s*("(?:[^"\\]|\\.)*"),/gm)) {
    const source = JSON.parse(key)
    const translated = JSON.parse(value)
    if (translated.trim()) have.add(source)
    if (ph(source) !== ph(translated)) {
      console.error(`${file}: placeholder mismatch in ${key}`)
      process.exitCode = 1
    }
  }
  const missing = [...keys].filter((k) => k.trim() && !have.has(k)).sort()
  if (missing.length) {
    missing.forEach((k) => missingKeys.add(k))
    console.error(`${missing.length} strings missing from src/locales/${file}:\n` + missing.join('\n'))
    process.exitCode = 1
  } else if (!process.argv.includes('--dump')) console.log(`i18n: ${file}, ${keys.size} strings, all translated`)
}
if (process.argv.includes('--dump')) console.log(JSON.stringify([...missingKeys].sort(), null, 1))
