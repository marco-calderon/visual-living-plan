import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROJECT_ICON_PARTS } from '../client/dashboard/projectIcons.ts'
import { DEFAULT_LOOK, findProjectIcons, lookChange, lookOf, looksRenamed, PROJECT_ICONS, readLooks, withLook, type ProjectLooks } from '../src/projectLook.ts'

test('there are at least 100 icons, each once, with a name of its own and a drawing', () => {
  assert.ok(PROJECT_ICONS.length >= 100)
  assert.equal(new Set(PROJECT_ICONS.map((choice) => choice.icon)).size, PROJECT_ICONS.length)
  assert.equal(new Set(PROJECT_ICONS.map((choice) => choice.name)).size, PROJECT_ICONS.length)
  for (const { icon } of PROJECT_ICONS) assert.ok(PROJECT_ICON_PARTS[icon], icon)
})

test('the search reads the name, the group, and the Lucide name', () => {
  const found = (typed: string) => findProjectIcons(typed).map((choice) => choice.icon)
  assert.deepEqual(found('knife'), ['utensils'])
  assert.deepEqual(found(' UTENSILS '), ['utensils'])
  assert.equal(found('nature').length, 14)
  assert.deepEqual(found('nature cat'), ['cat'])
  assert.deepEqual(found('zzz'), [])
  assert.equal(found('').length, PROJECT_ICONS.length)
})

test('saved looks that are not one are left out', () => {
  const tent = { color: 'green', icon: 'tent' }
  assert.deepEqual(readLooks({ camp: tent, lake: { color: 'green' }, hill: { color: 'constructor', icon: 'tent' }, pond: null }), { camp: tent })
  for (const value of [null, [], 'camp', undefined]) assert.deepEqual(readLooks(value), {})
  assert.deepEqual(lookOf({}, 'constructor'), DEFAULT_LOOK)
  assert.deepEqual(lookOf(undefined, 'Camp'), DEFAULT_LOOK)
})

test('a look follows its project', () => {
  const tent = { color: 'green', icon: 'tent' } as const
  const fish = { color: 'blue', icon: 'fish' } as const
  const looks: ProjectLooks = withLook(withLook({}, 'Camp', tent), 'Lake', fish)
  assert.deepEqual(looks, { camp: tent, lake: fish })
  assert.deepEqual(withLook(looks, 'CAMP', DEFAULT_LOOK), { lake: fish })
  assert.deepEqual(looksRenamed(looks, 'Camp', 'Base', false), { lake: fish, base: tent })
  assert.deepEqual(looksRenamed(looks, 'Camp', 'camp', false, fish), { lake: fish, camp: fish })
  assert.deepEqual(looksRenamed(looks, 'Camp', 'Lake', true), { lake: fish })
  assert.deepEqual(looksRenamed(looks, 'Camp', null, false), { lake: fish })
  // A look left from an earlier project with this name does not come back.
  assert.deepEqual(looksRenamed({ lake: fish }, 'Hill', 'Lake', false), {})
})

test('a request with a name is a rename, and one with only a look is not', () => {
  const look = { color: 'red', icon: 'heart' }
  assert.deepEqual(lookChange({ project: ' Camp ', look }), { project: 'Camp', look })
  assert.equal(lookChange({ project: 'Camp', name: 'Base', look }), null)
  assert.equal(lookChange({ project: 'Camp' }), null)
  assert.ok('error' in lookChange({ project: '', look })!)
  assert.ok('error' in lookChange({ project: 'Camp', look: { color: 'red' } })!)
})
