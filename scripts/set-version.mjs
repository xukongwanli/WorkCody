// Keep both lockfiles in sync without invoking a package manager's Git hooks.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../apps/desktop/', import.meta.url)))
const version = process.argv[2]
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) {
  throw new Error('Expected a stable version such as 0.1.3')
}
const changes = new Map()
for (const path of ['package.json', 'package-lock.json']) {
  const data = JSON.parse(readFileSync(path, 'utf8'))
  data.version = version
  if (data.packages) data.packages[''].version = version
  changes.set(path, JSON.stringify(data, null, 2) + '\n')
}
for (const path of ['src-tauri/Cargo.toml', 'src-tauri/Cargo.lock']) {
  const data = readFileSync(path, 'utf8')
  const entry = /^(name = "workcody"\nversion = ")[^"]+(")$/m
  if (!entry.test(data)) throw new Error('Missing WorkCody package in ' + path)
  changes.set(
    path,
    data.replace(entry, (_, start, end) => start + version + end),
  )
}
for (const [path, data] of changes) writeFileSync(path, data)
