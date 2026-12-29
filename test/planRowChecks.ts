import assert from 'node:assert/strict'
import type { Page } from 'playwright'
import type { PlanSteps } from '../src/planSteps.ts'

/**
 * How a plan row answers clicks and moves, checked the same way on the local service
 * (test/dashboardList.test.ts) and the hosted app (e2e/hosted-dashboard-rows.spec.ts).
 * The page must list these plans, with `library` directly above `trail`.
 */
export type RowPlans = {
  /** An open plan with a short title, and the address its title opens. */
  short: { id: string; url: string }
  /** An open plan with steps, questions, and a title that wraps on both widths. */
  long: string
  /** The plan listed right after `long`. */
  next: string
  finished: string
}

/** Steps one after the other, the first ones done. */
export const chain = (total: number, done: number): PlanSteps => ({
  nodes: Array.from({ length: total }, (_, index) => ({ id: `s${index}`, label: `Step ${index + 1}`, status: index < done ? 'done' : 'pending' })),
  links: Array.from({ length: Math.max(0, total - 1) }, (_, index) => ({ from: `s${index}`, to: `s${index + 1}` })),
})

/** Waits until the code of the diagrams is here. A row that opens before that grows once more when it arrives. */
export async function diagramsReady(page: Page) {
  await page.waitForLoadState('networkidle')
}

const rowOf = (id: string) => `.dash-row:has(#dash-plan-${id})`

export const rowPart = (page: Page, id: string, part: string) => page.locator(`${rowOf(id)} ${part}`)

export const chevron = (page: Page, id: string) => rowPart(page, id, '.dash-chevron')

/** Whether the row counts as open. True from the click, before it has grown. */
export const expanded = async (page: Page, id: string) => (await chevron(page, id).getAttribute('aria-expanded')) === 'true'

/** Waits until no row moves, and the closed ones are empty. */
export async function rowsStill(page: Page) {
  await page.waitForFunction(
    () =>
      !document.querySelector('.dash-row[data-open="closing"]') &&
      Array.from(document.querySelectorAll('.dash-row-fold, .dash-rows > li')).every((node) => node.getAnimations().length === 0),
  )
}

/** A press at a point of a part, whatever element is on top there. The default is its middle. */
async function press(page: Page, id: string, part: string, at?: (box: { x: number; y: number; width: number; height: number }) => [number, number]) {
  await rowPart(page, id, part).first().scrollIntoViewIfNeeded()
  const box = await rowPart(page, id, part).first().boundingBox()
  assert.ok(box, `${id} ${part}`)
  const [x, y] = at ? at(box) : [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.click(x, y)
}

async function expectState(page: Page, id: string, open: boolean, what: string) {
  await page.waitForFunction(
    ([row, want]) => document.querySelector(`${row} .dash-chevron`)?.getAttribute('aria-expanded') === want,
    [rowOf(id), String(open)] as const,
    { timeout: 2000 },
  ).catch(() => assert.fail(`${what} should leave ${id} ${open ? 'open' : 'closed'}`))
  await rowsStill(page)
}

/** Every place a click can land on a row, and what it does there. */
export async function checkRowClicks(page: Page, plans: RowPlans) {
  const { short, long, finished } = plans
  const home = page.url()

  // The link is the title's text and no wider.
  const link = rowPart(page, short.id, '.dash-row-title a')
  assert.equal(new URL((await link.getAttribute('href')) ?? '', home).href, short.url)
  const [linkBox, chevronBox] = [await link.boundingBox(), await chevron(page, short.id).boundingBox()]
  assert.ok(linkBox && linkBox.height >= 44)
  assert.ok(chevronBox && chevronBox.width >= 48 && chevronBox.height >= 44)
  assert.ok(chevronBox.x + chevronBox.width <= page.viewportSize()!.width)

  const besideTitle = (box: { x: number; y: number; width: number; height: number }): [number, number] => [box.x + box.width - 6, box.y + box.height / 2]
  const heads: Array<[string, string, typeof besideTitle?]> = [
    [short.id, '.dash-ring'],
    [short.id, '.dash-row-name', besideTitle],
    [short.id, '.dash-row-when'],
    [short.id, '.dash-chevron'],
    [long, '.dash-ask'],
    [finished, '.dash-row-title'],
    [short.id, '.progress-steps'],
  ]
  for (const [id, part, at] of heads) {
    await press(page, id, part, at)
    await expectState(page, id, true, `a click on ${part}`)
    await press(page, id, part, at)
    await expectState(page, id, false, `a second click on ${part}`)
  }

  // The expanded area, its text, and its empty space. The diagram moves under a drag, so a press on it stays there.
  await chevron(page, short.id).click()
  await expectState(page, short.id, true, 'the chevron')
  await press(page, short.id, '.progress-diagram', (box) => [box.x + 6, box.y + box.height - 6])
  await page.waitForTimeout(500)
  assert.equal(await expanded(page, short.id), true, 'a press on the diagram')
  await chevron(page, short.id).click()
  await rowsStill(page)
  for (const part of ['.dash-quiet p', '.dash-row-foot']) {
    await chevron(page, short.id).click()
    await expectState(page, short.id, true, 'the chevron')
    await press(page, short.id, part, part === '.dash-row-foot' ? (box) => [box.x + box.width / 2, box.y + box.height - 3] : undefined)
    await expectState(page, short.id, false, `a click on ${part}`)
  }
  assert.equal(page.url(), home)

  // Selecting text there, by a drag or a double-click, keeps the row open.
  await chevron(page, short.id).click()
  await rowsStill(page)
  const text = await rowPart(page, short.id, '.dash-quiet p').first().boundingBox()
  assert.ok(text)
  const selected = () => page.evaluate(() => String(window.getSelection()))
  await page.mouse.move(text.x + 2, text.y + text.height / 2)
  await page.mouse.down()
  await page.mouse.move(text.x + 60, text.y + text.height / 2, { steps: 4 })
  await page.mouse.up()
  assert.notEqual(await selected(), '')
  await page.waitForTimeout(400)
  assert.equal(await expanded(page, short.id), true, 'a drag over text')
  await page.mouse.click(text.x + 8, text.y + text.height / 2, { clickCount: 2, delay: 20 })
  assert.notEqual(await selected(), '')
  await page.waitForTimeout(400)
  assert.equal(await expanded(page, short.id), true, 'a double-click on text')
  // A click on the selected word is an ordinary one.
  await page.waitForTimeout(700)
  await page.mouse.click(text.x + 8, text.y + text.height / 2)
  await expectState(page, short.id, false, 'a click on selected text')
  await chevron(page, short.id).click()
  await rowsStill(page)
  // A click and, before it acts, a drag nearby.
  await page.mouse.click(text.x + 8, text.y + text.height / 2)
  await page.waitForTimeout(100)
  await page.mouse.move(text.x + 30, text.y + text.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(300)
  await page.mouse.move(text.x + 90, text.y + text.height / 2, { steps: 4 })
  await page.mouse.up()
  assert.notEqual(await selected(), '')
  await page.waitForTimeout(400)
  assert.equal(await expanded(page, short.id), true, 'a drag right after a click')
  // A slow double-click, whose second press comes after the row began to close.
  await page.waitForTimeout(600)
  await press(page, short.id, '.dash-ring')
  await expectState(page, short.id, false, 'the ring')
  await chevron(page, long).click()
  await rowsStill(page)
  const line = await rowPart(page, long, '.dash-quiet p').first().boundingBox()
  assert.ok(line)
  for (const gap of [350, 420, 480]) {
    await page.mouse.click(line.x + 8, line.y + line.height / 2)
    await page.waitForTimeout(gap)
    await page.mouse.down({ clickCount: 2 })
    await page.mouse.up({ clickCount: 2 })
    await page.waitForTimeout(400)
    await rowsStill(page)
    assert.equal(page.url(), home)
    assert.equal(await expanded(page, long), true, `a double-click ${gap} ms apart`)
    assert.equal(await page.locator('.dash-chevron[aria-expanded="true"]').count(), 1)
    await page.waitForTimeout(600)
  }
  // A press held over the moment the click on the text would act still reaches what it was on.
  const textThenHeld = async (id: string, part: string) => {
    if (!(await expanded(page, long))) await chevron(page, long).click()
    await rowsStill(page)
    await page.waitForTimeout(600)
    const target = await rowPart(page, id, part).boundingBox()
    assert.ok(target)
    await page.mouse.click(line.x + 8, line.y + line.height / 2)
    await page.waitForTimeout(150)
    await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(300)
    await page.mouse.up()
    await page.waitForTimeout(400)
    await rowsStill(page)
  }
  await textThenHeld(long, '.dash-chevron')
  assert.equal(await expanded(page, long), false, 'the chevron held after a click on text')
  await textThenHeld(short.id, '.dash-ring')
  assert.deepEqual([await expanded(page, long), await expanded(page, short.id)], [false, true], 'another row held after a click on text')
  await textThenHeld(long, '.dash-delete')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Cancel' }).waitFor({ state: 'hidden' })
  assert.equal(await expanded(page, long), true, 'Delete held after a click on text')
  await chevron(page, long).click()
  await rowsStill(page)
  await chevron(page, short.id).click()
  await rowsStill(page)
  await page.mouse.click(text.x + 8, text.y + text.height / 2, { clickCount: 2, delay: 20 })
  assert.notEqual(await selected(), '')
  // With text still selected, the line above it closes the row.
  await press(page, short.id, '.dash-ring')
  await expectState(page, short.id, false, 'a click on the ring after a selection')

  // Delete asks first, and neither its dialog nor its button moves the row.
  await chevron(page, short.id).click()
  await rowsStill(page)
  await rowPart(page, short.id, '.dash-delete').click()
  const cancel = page.getByRole('button', { name: 'Cancel' })
  await cancel.click()
  await cancel.waitFor({ state: 'hidden' })
  assert.equal(await expanded(page, short.id), true, 'Delete and its dialog')

  // A press that closes a popover does that alone, on the row, the chevron, and the title.
  const popover = page.locator('#dash-options')
  for (const part of ['.dash-ring', '.dash-chevron', '.dash-row-title a']) {
    await page.getByRole('button', { name: 'View and search options' }).click()
    await popover.waitFor()
    const covered = await popover.boundingBox()
    const box = await rowPart(page, short.id, part).boundingBox()
    assert.ok(covered && box)
    const [x, y] = [box.x + Math.min(8, box.width / 2), box.y + box.height / 2]
    if (x > covered.x && y < covered.y + covered.height) {
      await page.keyboard.press('Escape')
      await popover.waitFor({ state: 'hidden' })
      continue
    }
    await page.mouse.click(x, y)
    await popover.waitFor({ state: 'hidden' })
    await page.waitForTimeout(100)
    assert.equal(await expanded(page, short.id), true, `a press on ${part} that closes a popover`)
    assert.equal(page.url(), home)
  }

  // The keyboard: the chevron keeps focus, and a closed row has nothing to reach.
  await chevron(page, short.id).focus()
  for (const key of ['Enter', 'Space', 'Enter']) {
    const before = await expanded(page, short.id)
    await page.keyboard.press(key)
    await expectState(page, short.id, !before, key)
    assert.equal(await chevron(page, short.id).evaluate((node) => node === document.activeElement), true)
  }
  assert.equal(await expanded(page, short.id), false)
  assert.equal(await rowPart(page, short.id, '.dash-row-fold :is(a, button, p)').count(), 0)
  assert.equal(await rowPart(page, short.id, '.dash-chevron').getAttribute('aria-controls'), `dash-plan-${short.id}`)

  // The title opens the plan, by a click, by Enter, and from an open row.
  await page.route(short.url, (route) => route.fulfill({ contentType: 'text/html', body: 'The plan page' }))
  const opens: Array<() => Promise<void>> = [
    () => press(page, short.id, '.dash-row-title a'),
    async () => {
      await link.focus()
      await page.keyboard.press('Enter')
    },
    async () => {
      await chevron(page, short.id).click()
      await rowsStill(page)
      await press(page, short.id, '.dash-row-title a')
    },
    async () => {
      await chevron(page, short.id).click()
      await rowPart(page, short.id, '[aria-label="Open plan"]').click()
    },
  ]
  for (const act of opens) {
    await act()
    await page.waitForURL(short.url)
    await page.goto(home)
    await chevron(page, short.id).waitFor()
    await page.waitForFunction(() => !document.querySelector('.dash-list[aria-busy]'))
  }
}

type Frame = { height: number; bottom: number; nextTop: number; titleBottom: number; bodyBottom: number; after: number }

/** Holds every row at one moment of its movement and measures it. */
async function frameAt(page: Page, id: string, next: string, ms: number): Promise<Frame> {
  return page.evaluate(
    ([row, below, time]) => {
      for (const animation of document.getAnimations()) {
        if (!(animation instanceof CSSTransition)) continue
        animation.pause()
        animation.currentTime = time
      }
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
      const list = document.querySelector('.dash-rows')!.getBoundingClientRect()
      const here = box(row)
      return {
        height: here.height,
        bottom: here.bottom,
        nextTop: box(below).top,
        titleBottom: box(`${row} .dash-row-title`).bottom,
        bodyBottom: box(`${row} .dash-row-clip`).bottom,
        after: list.bottom,
      }
    },
    [rowOf(id), rowOf(next), ms] as const,
  )
}

const release = (page: Page) => page.evaluate(() => document.getAnimations().forEach((animation) => animation.play()))

const height = (page: Page, id: string) => page.locator(rowOf(id)).evaluate((node) => node.getBoundingClientRect().height)

/** Opens or closes with the row held at the start, so no frame of it is lost on a slow machine. */
async function toggleHeld(page: Page, id: string) {
  await page.evaluate((row) => document.querySelector<HTMLElement>(`${row} .dash-chevron`)!.click(), rowOf(id))
  await page.waitForFunction((row) => document.querySelector(`${row} .dash-row-fold`)!.getAnimations().length > 0, rowOf(id))
}

function rising(values: number[], what: string) {
  for (let index = 1; index < values.length; index += 1) assert.ok(values[index]! > values[index - 1]!, `${what}: ${values.join(', ')}`)
}

/** The movement: its steps, a second row, a click midway, many clicks, and reduced motion. */
export async function checkRowMotion(page: Page, { long, next, short }: RowPlans) {
  await rowsStill(page)
  const [closed, nextClosed] = [await height(page, long), await height(page, next)]

  await toggleHeld(page, long)
  const growing: Frame[] = []
  for (const ms of [0, 20, 50, 100, 199]) growing.push(await frameAt(page, long, next, ms))
  await release(page)
  await rowsStill(page)
  const open = await height(page, long)
  assert.ok(open > closed + 100)
  assert.ok(Math.abs(growing[0]!.height - closed) < 1, 'no jump at the start')
  assert.ok(Math.abs(growing.at(-1)!.height - open) < 2, 'no jump at the end')
  rising(growing.map((frame) => frame.height), 'the row grows')
  rising(growing.map((frame) => frame.nextTop), 'the next row moves down')
  rising(growing.map((frame) => frame.after), 'what follows the list moves down')
  for (const frame of growing) {
    assert.ok(Math.abs(frame.nextTop - frame.bottom) < 0.5, 'the next row stays at its end')
    assert.ok(frame.bodyBottom <= frame.nextTop && frame.titleBottom <= frame.nextTop, 'nothing is drawn over the next row')
  }

  await toggleHeld(page, long)
  const shrinking: Frame[] = []
  for (const ms of [199, 100, 50, 20, 0]) shrinking.push(await frameAt(page, long, next, ms))
  rising(shrinking.map((frame) => frame.height), 'the row shrinks')
  assert.ok(Math.abs(shrinking[0]!.height - closed) < 2 && Math.abs(shrinking.at(-1)!.height - open) < 1)
  // Its contents stay until the end, out of reach of Tab.
  assert.equal(await rowPart(page, long, '.dash-row-actions').evaluate((node) => (node as HTMLElement).inert), true)
  await release(page)
  await rowsStill(page)
  assert.equal(await height(page, long), closed)
  assert.equal(await rowPart(page, long, '.dash-row-body').count(), 0)

  // A second row: both move, and only the second is open at the end.
  await chevron(page, long).click()
  await rowsStill(page)
  await toggleHeld(page, next)
  await frameAt(page, long, next, 50)
  const [leaving, coming] = [await height(page, long), await height(page, next)]
  assert.ok(leaving > closed + 5 && leaving < open - 5, `the first row is midway: ${leaving}`)
  assert.ok(coming > nextClosed + 5, `the second row is midway: ${coming}`)
  await release(page)
  await rowsStill(page)
  assert.deepEqual([await expanded(page, long), await expanded(page, next)], [false, true])
  assert.equal(await page.locator('.dash-row-body').count(), 1)
  await chevron(page, next).click()
  await rowsStill(page)

  // A click midway turns the row around from where it is.
  await toggleHeld(page, long)
  const midway = (await frameAt(page, long, next, 40)).height
  assert.ok(midway > closed + 5 && midway < open - 5)
  await toggleHeld(page, long)
  assert.ok(Math.abs((await frameAt(page, long, next, 0)).height - midway) < 2, 'it turns around in place')
  await release(page)
  await rowsStill(page)
  assert.equal(await height(page, long), closed)

  // Any number of quick clicks ends fully open or fully closed.
  for (const [clicks, end] of [[5, open], [6, open], [7, closed]] as const) {
    for (let index = 0; index < clicks; index += 1) {
      await press(page, long, '.dash-ring')
      await page.waitForTimeout(index * 12)
    }
    await rowsStill(page)
    assert.ok(Math.abs((await height(page, long)) - end) < 1, `${clicks} clicks`)
    assert.equal(await rowPart(page, long, '.dash-row-body').count(), end === open ? 1 : 0)
  }

  await page.emulateMedia({ reducedMotion: 'reduce' })
  const atOnce = await page.evaluate((row) => {
    const node = document.querySelector<HTMLElement>(row)!
    node.querySelector<HTMLElement>('.dash-chevron')!.click()
    return new Promise<number[]>((done) => {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const first = node.getBoundingClientRect().height
          setTimeout(() => done([first, node.getBoundingClientRect().height, node.querySelector('.dash-row-fold')!.getAnimations().length]), 100)
        }),
      )
    })
  }, rowOf(long))
  assert.deepEqual(atOnce, [open, open, 0])
  await chevron(page, long).click()
  assert.equal(await rowPart(page, long, '.dash-row-body').count(), 0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  assert.equal(await expanded(page, short.id), false)
}

/** `refresh` makes the page read a list where `id` has changed and moved to another place. */
export async function checkUpdateMidway(page: Page, id: string, next: string, refresh: () => Promise<void>, arrived: string) {
  await rowsStill(page)
  const closed = await height(page, id)
  await toggleHeld(page, id)
  const before = (await frameAt(page, id, next, 40)).height
  await refresh()
  await page.waitForTimeout(400)
  // Held midway, the row neither jumps nor starts again when the list changes.
  assert.ok(before > closed + 5)
  assert.ok(Math.abs((await height(page, id)) - before) < 1, `an update midway: ${await height(page, id)} after ${before}`)
  await release(page)
  await rowPart(page, id, '.dash-row-when').getByText(arrived).waitFor()
  await rowsStill(page)
  assert.equal(await expanded(page, id), true)
  assert.ok((await height(page, id)) > closed + 100)
}

