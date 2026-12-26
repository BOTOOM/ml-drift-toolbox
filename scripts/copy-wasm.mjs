import { cpSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
for (const [pkg, dest] of [['core', 'wasm'], ['../@litert-lm/core', 'wasm-lm']]) {
  const from = join(root, 'node_modules/@litertjs', pkg, 'wasm')
  const to = join(root, 'public', dest)
  rmSync(to, { recursive: true, force: true })
  mkdirSync(to, { recursive: true })
  cpSync(from, to, { recursive: true })
}
