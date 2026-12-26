import test from 'node:test'
import assert from 'node:assert/strict'
import {
  LEGACY_SETTINGS_BACKUP_KEY,
  loadPreferences,
  readLocal,
  removeCustomRelay,
  saveLocal,
  savePreferences,
  shouldCheck,
  shouldNotify,
  upsertCustomRelay,
} from '../src/preferences.ts'

function installMockStorage() {
  const storage = new Map()
  globalThis.localStorage = {
    getItem: (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, String(value)),
  }
  return storage
}

test('automatic checks are throttled across launches and can be turned off', () => {
  const start = 1000000000
  assert.equal(shouldCheck('manual', undefined, start), false)
  assert.equal(shouldCheck('daily', undefined, start), true)
  assert.equal(shouldCheck('daily', start, start + 86399999), false)
  assert.equal(shouldCheck('daily', start, start + 86400000), true)
  assert.equal(shouldCheck('weekly', start, start + 86400000), false)
  assert.equal(shouldCheck('weekly', start, start + 604800000), true)
  assert.equal(shouldCheck('daily', start, start - 1), true)
})

test('skip and reminder affect just one release', () => {
  const cached = { status: 'available', version: '1.2.3' }
  const remind = { version: '1.2.3', until: 100 }
  assert.equal(shouldNotify({ cached, remind }, 99), false)
  assert.equal(shouldNotify({ cached, remind }, 100), true)
  assert.equal(shouldNotify({ cached, skipped: cached.version }, 110), false)
  assert.equal(
    shouldNotify({ cached: { ...cached, version: '1.2.4' }, remind, skipped: '1.2.3' }, 1),
    true,
  )
  assert.equal(shouldNotify({ cached: { status: 'current' } }, 1), false)
})

test('v0.1.4 preferences migrate cleanly, back up non-sensitive settings once, and ignore transport: direct', () => {
  installMockStorage()

  saveLocal('settings', {
    theme: 'dark',
    start: 'new',
    transport: 'direct',
    direction: 'receive',
    refresh: '15',
    frequency: 'weekly',
    unexpectedSecret: 'must-never-be-backed-up',
  })

  const migrated = loadPreferences()
  assert.equal('transport' in migrated, false)
  assert.deepEqual(migrated, {
    theme: 'dark',
    start: 'new',
    direction: 'receive',
    refresh: '15',
    frequency: 'weekly',
    customRelays: [],
  })

  const backup = readLocal(LEGACY_SETTINGS_BACKUP_KEY)
  assert.deepEqual(backup, {
    theme: 'dark',
    start: 'new',
    transport: 'direct',
    direction: 'receive',
    refresh: '15',
    frequency: 'weekly',
  })
  assert.equal('unexpectedSecret' in backup, false)

  // Saving v0.1.5 preferences drops transport and preserves original backup
  assert.equal(
    savePreferences({
      ...migrated,
      direction: 'two-way',
    }),
    true,
  )
  const reloaded = loadPreferences()
  assert.equal(reloaded.direction, 'two-way')
  assert.equal('transport' in readLocal('settings'), false)
  assert.equal(readLocal(LEGACY_SETTINGS_BACKUP_KEY).direction, 'receive')
})

test('custom relays round-trip, deduplicate, and never include official or invalid hosts', () => {
  const storage = installMockStorage()
  const official = { host: 'hk.relay.workcody.app', port: 7000 }
  const legacy = { host: '150.109.74.164', port: 7000 }

  let list = []
  list = upsertCustomRelay(list, { name: 'Team Tokyo', host: 'tokyo.example.org', port: 7000 }, [
    official,
    legacy,
  ])
  list = upsertCustomRelay(
    list,
    { name: 'Renamed Tokyo', host: 'tokyo.example.org', port: 7000 },
    [official, legacy],
  )
  list = upsertCustomRelay(list, { name: 'HK Official', ...official }, [official, legacy])
  list = upsertCustomRelay(list, { name: 'Bad URL', host: 'https://bad.example', port: 7000 }, [
    official,
    legacy,
  ])

  assert.deepEqual(list, [{ name: 'Renamed Tokyo', host: 'tokyo.example.org', port: 7000 }])

  const defaults = {
    theme: 'system',
    start: 'connections',
    direction: 'send',
    refresh: '30',
    frequency: 'daily',
    customRelays: [],
  }

  savePreferences({
    ...defaults,
    customRelays: list,
  })
  assert.deepEqual(loadPreferences().customRelays, list)

  const afterRemove = removeCustomRelay(list, { host: 'tokyo.example.org', port: 7000 })
  assert.deepEqual(afterRemove, [])

  saveLocal('settings', { theme: 123, frequency: 'secondly', customRelays: [{ host: 'bad/host', port: 0 }] })
  assert.deepEqual(loadPreferences(), defaults)
  storage.set('workcody.settings', '{')
  assert.deepEqual(loadPreferences(), defaults)
})
