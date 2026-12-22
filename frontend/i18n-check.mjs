// --source prints English keys. --dump [--lang code] prints missing keys.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { parseSync } from 'vite'

const { values } = parseArgs({ options: {
  lang: { type: 'string' }, dump: { type: 'boolean' }, source: { type: 'boolean' }, catalog: { type: 'boolean' },
} })
const walk = (dir) => readdirSync(dir).flatMap(name => {
  const file = join(dir, name)
  return statSync(file).isDirectory() ? walk(file) : [file]
})
function visit(file, callback) {
  function descend(node) {
    if (!node || typeof node !== 'object') return
    callback(node)
    for (const child of Object.values(node)) descend(child)
  }
  const { program, errors } = parseSync(file, readFileSync(file, 'utf8'))
  if (errors.length) throw Error(file + ': ' + errors[0].message)
  descend(program)
}
const keys = new Set()
for (const file of walk('src').filter(f => /\.tsx?$/.test(f) && !f.includes('locales'))) {
  visit(file, node => {
    if (node.type !== 'CallExpression' || node.callee.type !== 'Identifier') return
    const name = node.callee.name
    const args = name === 'plural' ? node.arguments.slice(1, 3) : ['t', 'N_'].includes(name) ? node.arguments.slice(0, 1) : []
    for (const arg of args) if (typeof arg.value === 'string' && arg.value.trim()) keys.add(arg.value)
  })
}
if (values.source) {
  console.log(JSON.stringify([...keys].sort()))
  process.exit(0)
}

const codes = readdirSync('src/locales').filter(f => f.endsWith('.ts')).map(f => f.slice(0, -3))
const registered = JSON.parse(readFileSync('../backend/app/locales/languages.json', 'utf8'))
for (const [code, meta] of Object.entries(registered)) {
  if (code !== 'en' && !codes.includes(code)) throw Error('Missing frontend locale: ' + code)
  if (!Intl.DateTimeFormat.supportedLocalesOf(meta.locale).length) throw Error('Unsupported locale: ' + meta.locale)
  const rules = new Intl.PluralRules(meta.locale)
  if (rules.resolvedOptions().pluralCategories.some(form => !['one', 'other'].includes(form))) {
    throw Error('Additional plural forms need explicit translations: ' + code)
  }
  for (let n = 0; n <= 200; n++) {
    if (meta.singularCounts.includes(n) !== (rules.select(n) === 'one')) throw Error('Plural rule mismatch: ' + code)
  }
}
if (!codes.length || (values.lang && !codes.includes(values.lang))) throw Error('Unknown or missing locale')
if (values.catalog && !values.lang) throw Error('--catalog requires --lang')
const missing = {}
const placeholders = s => [...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join()
for (const code of values.lang ? [values.lang] : codes) {
  const strings = new Map()
  visit('src/locales/' + code + '.ts', node => {
    if (node.type !== 'Property' || typeof node.key.value !== 'string') return
    const key = node.key.value
    if (typeof node.value.value !== 'string' || strings.has(key)) throw Error(code + ': invalid or duplicate key ' + key)
    const text = node.value.value
    if (placeholders(key) !== placeholders(text)) throw Error(code + ': placeholder mismatch ' + key)
    strings.set(key, text)
  })
  if (values.catalog) { console.log(JSON.stringify(Object.fromEntries(strings))); process.exit(0) }
  missing[code] = [...keys].filter(k => !strings.get(k)?.trim()).sort()
  if (missing[code].length) process.exitCode = 1
  if (!values.dump) {
    console.log(code + ': ' + keys.size + ' strings, ' + missing[code].length + ' missing')
    for (const text of missing[code]) console.error('  ' + text)
  }
}
if (values.dump) console.log(JSON.stringify(values.lang ? missing[values.lang] : codes.length === 1 ? missing[codes[0]] : missing))
