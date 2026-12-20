import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'

const root = new URL('../', import.meta.url)
const target = new URL('public/models/Serin.glb', root)
const expected = '9af68396f3929b676ac3990d3831d35052965890af0361b6749d9c5f7c2e23eb'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
let existing
try {
  existing = readFileSync(target)
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
if (!existing) {
  const bytes = Buffer.concat(Array.from({length: 5}, (_, i) =>
    readFileSync(new URL('model-parts/Serin.part0' + i, root))))
  if (digest(bytes) !== expected) throw new Error('Incomplete or damaged Serin model parts')
  mkdirSync(new URL('.', target), { recursive: true })
  writeFileSync(target, bytes, {flag:'wx'})
}
