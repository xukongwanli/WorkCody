import test from 'node:test'
import assert from 'node:assert/strict'
import { loadPreferences, saveLocal, shouldCheck, shouldNotify } from '../src/preferences.ts'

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

test('preferences round-trip and corrupt settings revert to safe defaults', () => {
  const storage = new Map()
  globalThis.localStorage = {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  }
  const defaults = loadPreferences()
  const prefs = {
    theme: 'dark',
    start: 'new',
    transport: 'stcp',
    direction: 'receive',
    refresh: 'manual',
    frequency: 'weekly',
  }
  saveLocal('settings', prefs)
  assert.deepEqual(loadPreferences(), prefs)
  saveLocal('settings', { theme: 123, frequency: 'secondly' })
  assert.deepEqual(loadPreferences(), defaults)
  storage.set('workcody.settings', '{')
  assert.deepEqual(loadPreferences(), defaults)
})
