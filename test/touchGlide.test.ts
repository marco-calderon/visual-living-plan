import assert from 'node:assert/strict'
import test from 'node:test'
import { glide, swipeSpeed } from '../client/execution-canvas/adapters/reactFlow/touchGlide.ts'

/** A finger that moves by `dx` and `dy` every 16 ms. */
const swipe = (dx: number, dy: number, count = 8) => Array.from({ length: count }, (_, index) => ({ x: 200 + dx * index, y: 300 + dy * index, time: 1000 + 16 * index }))
const lastTime = (samples: Array<{ time: number }>) => samples.at(-1)!.time

test('a swipe leaves with the speed of the finger, on both axes', () => {
  const samples = swipe(-16, 8)
  assert.deepEqual(swipeSpeed(samples, lastTime(samples) + 5), { x: -1, y: 0.5 })
})

test('only the last moments of a swipe count', () => {
  const slow = swipe(0, 0, 20)
  const fast = swipe(16, 0, 8).map((sample) => ({ ...sample, time: sample.time + 16 * 20 }))
  assert.equal(swipeSpeed([...slow, ...fast], lastTime(fast)).x, 1)
})

test('a slow finger, a finger that rested, and a tap do not throw the canvas', () => {
  const still = { x: 0, y: 0 }
  assert.deepEqual(swipeSpeed(swipe(1, 1), lastTime(swipe(1, 1))), still)
  assert.deepEqual(swipeSpeed(swipe(16, 0), lastTime(swipe(16, 0)) + 200), still)
  assert.deepEqual(swipeSpeed(swipe(16, 0, 1), 1005), still)
  assert.deepEqual(swipeSpeed([], 1000), still)
})

test('a tap that slips a little does not throw the canvas', () => {
  const slip = swipe(2, 0, 5)
  assert.deepEqual(swipeSpeed(slip, lastTime(slip)), { x: 0, y: 0 })
})

test('a very fast swipe keeps its direction at the highest speed', () => {
  const samples = swipe(300, 400)
  const speed = swipeSpeed(samples, lastTime(samples))
  assert.ok(Math.abs(Math.hypot(speed.x, speed.y) - 5) < 1e-9)
  assert.ok(Math.abs(speed.y / speed.x - 4 / 3) < 1e-9)
})

test('a glide goes as far on a slow screen as on a fast one', () => {
  const run = (frame: number) => {
    let speed = { x: 2, y: 0 }
    let x = 0
    for (let time = 0; time < 960; time += frame) {
      const next = glide(speed, frame)
      x += next.by.x
      speed = next.speed
    }
    return { x, speed: speed.x }
  }
  const fast = run(8)
  const slow = run(32)
  assert.ok(Math.abs(fast.x - slow.x) < 0.01)
  assert.ok(fast.speed > 0 && fast.speed < 0.5)
  assert.ok(fast.x > 700 && fast.x < 1000)
})
