import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { openQuestions, planActivity, type DashboardPayload } from '../src/dashboard.ts'
import { groupPlans, listPlans, movedText, projectNames, sharedProject, type PlanReader } from '../src/dashboardFormat.ts'
import { readGitSnapshot, repositoryName } from '../src/gitStatus.ts'
import { parsePlan } from '../src/parse.ts'
import { projectHint, projectsNote } from '../src/mcp/projectTools.ts'
import { projectInSource } from '../src/planMdx/frontmatter.ts'
import { withMovedPlans, withNewProject, withRenamedProject } from '../src/projectEdits.ts'
import {
  createdRecord,
  listProjects,
  newProject,
  PLANS_MOVED_LIMIT,
  planProject,
  planProjectChange,
  projectChange,
  projectChoice,
  plansMove,
  projectName,
  readCreatedProjects,
  readRenames,
  reclaimProject,
  type ProjectList,
} from '../src/planProject.ts'
import { searchPlans } from '../src/planSearch.ts'
import { startRegistryServer } from '../src/registryService.ts'

const WORKFLOW = '<workflow id="path" title="Path">\n```workflow\none | One | one\n```\n</workflow>\n'
const plan = (title: string, project?: string) =>
  `---\ntitle: ${title}\n${project ? `project: ${project}\n` : ''}---\n# ${title}\n\n<phase id="one" title="One" status="active">\nWork.\n</phase>\n\n${WORKFLOW}`

test('a project name is one trimmed line of at most 60 characters', () => {
  assert.equal(projectName('  Recipe \n box '), 'Recipe box')
  assert.equal(projectName('   '), null)
  assert.equal(projectName(2048), '2048')
  assert.equal(projectName(['a']), null)
  assert.equal(projectName('x'.repeat(80))?.length, 60)
  // The section for plans without a project has this name, so no project can.
  assert.equal(projectName(' no  PROJECT '), null)
  assert.equal(projectChoice({ project: 'No project' }), '')
  assert.equal(projectName('\u200b\u200b'), null)
  for (const hidden of ['\u200c', '\u200d', '\u3164']) assert.equal(projectName(hidden), null)
  assert.equal(projectName('shelf\u200cful'), 'shelf\u200cful')
  assert.equal(projectName('\u202egnp.exe'), 'gnp.exe')
  assert.equal(projectName('\u{1f469}\u200d\u{1f33e} Farm'), '\u{1f469}\u200d\u{1f33e} Farm')
  assert.equal(projectInSource(plan('Seeds', 'Community garden')), 'Community garden')
  assert.equal(projectInSource('---\nproject: [broken\n---\n# Seeds\n'), null)
  assert.equal(projectInSource('# Seeds\n'), null)
  assert.equal(parsePlan(plan('Seeds', 'Community garden')).project, 'Community garden')
})

test("the person's choice wins over the plan, and the plan over its repository", () => {
  assert.equal(planProject({ choice: 'Trail guide', source: 'Recipe box', repo: 'recipes' }), 'Trail guide')
  assert.equal(planProject({ choice: '', source: 'Recipe box', repo: 'recipes' }), null)
  assert.equal(planProject({ choice: null, source: 'Recipe box', repo: 'recipes' }), 'Recipe box')
  assert.equal(planProject({ repo: 'recipes' }), 'recipes')
  assert.equal(planProject({}), null)
  assert.equal(projectChoice({ project: null }), '')
  assert.equal(projectChoice({ project: ' Recipe box ' }), 'Recipe box')
  assert.equal(projectChoice({ project: 4 }), undefined)
  assert.equal(projectChoice(null), undefined)
})

test('the list of projects counts each plan once, under the spelling used last', () => {
  assert.deepEqual(
    listProjects([
      { id: 'a', project: 'Trail guide', usedAt: 5 },
      { id: 'b', project: 'recipe BOX', usedAt: 1 },
      { id: 'c', project: 'Recipe box', usedAt: 9 },
      { id: 'c', project: 'Recipe box', usedAt: 3 },
      { id: 'd', project: null, usedAt: 4 },
    ]),
    {
      projects: [
        { name: 'Recipe box', plans: 2, lastUsedAt: 9, created: false },
        { name: 'Trail guide', plans: 1, lastUsedAt: 5, created: false },
      ],
      loose: 1,
    },
  )
})

test('a created project stays without plans, follows a rename, and is gone after a merge or a removal', () => {
  const created = readCreatedProjects({ a: 'Winter market', b: {}, c: ' winter  MARKET ', d: 'No project', e: 'Quilts' })
  assert.deepEqual(created, ['Winter market', 'Quilts'])
  assert.deepEqual(readCreatedProjects(['Quilts']), [])
  assert.deepEqual(createdRecord(created), { 'winter market': 'Winter market', quilts: 'Quilts' })
  const list = listProjects([{ id: 'a', project: 'QUILTS', usedAt: 5 }], created).projects
  assert.deepEqual(list, [
    { name: 'QUILTS', plans: 1, lastUsedAt: 5, created: true },
    { name: 'Winter market', plans: 0, lastUsedAt: null, created: true },
  ])
  const after = (project: string, name: string | null, merge = false) => {
    const planned = planProjectChange({ project, name, merge }, list, new Map(), created)
    return planned.status === 'ok' ? planned.created : planned.status
  }
  assert.deepEqual(after('winter market', 'Spring market'), ['Quilts', 'Spring market'])
  assert.equal(after('Winter market', 'quilts'), 'taken')
  assert.deepEqual(after('Winter market', 'quilts', true), ['Quilts'])
  assert.deepEqual(after('Winter market', null), ['Quilts'])
  // A created project that joins one that lives by its plans makes it stay too.
  const mixed = listProjects([{ id: 'a', project: 'Trail guide', usedAt: 1 }], ['Quilts']).projects
  const joined = planProjectChange({ project: 'Quilts', name: 'trail guide', merge: true }, mixed, new Map(), ['Quilts'])
  assert.deepEqual(joined.status === 'ok' && joined.created, ['Trail guide'])
})

test('a request to create a project or to move plans is checked', () => {
  assert.deepEqual(newProject({ name: ' Winter  market ' }), { name: 'Winter market' })
  for (const body of [null, 'x', {}, { name: '' }, { name: 7 }, { name: 'no PROJECT' }]) assert.ok('error' in newProject(body), JSON.stringify(body))
  assert.deepEqual(plansMove({ plans: ['a', 'b', 'a', 7], project: ' Trail  guide ' }), { ids: ['a', 'b'], choice: 'Trail guide' })
  assert.deepEqual(plansMove({ plans: ['a'], project: null }), { ids: ['a'], choice: '' })
  const many = Array.from({ length: PLANS_MOVED_LIMIT + 1 }, (_, index) => String(index))
  for (const body of [null, { plans: ['a'] }, { plans: ['a'], project: 7 }, { plans: [], project: null }, { plans: 'a', project: null }, { plans: many, project: null }])
    assert.ok('error' in plansMove(body), JSON.stringify(body)?.slice(0, 60))
})

test('a dashboard shows a move, a rename, and a new project before the next read', () => {
  const entry = (name: string, plans: number, made = false) => ({ name, plans, lastUsedAt: plans ? 1 : null, created: made })
  const body = {
    plans: [{ id: 'a', project: 'Trail guide' }, { id: 'b', project: 'trail guide' }, { id: 'c', project: null }, { id: 'd', project: 'Quilts' }],
    projects: [entry('Quilts', 1, true), entry('Trail guide', 3)],
  }
  const shown = (next: typeof body) => [next.plans.map((plan) => plan.project), next.projects.map((project) => [project.name, project.plans])]
  assert.deepEqual(shown(withMovedPlans(body, ['a', 'c', 'gone'], 'Radio')), [['Radio', 'trail guide', 'Radio', 'Quilts'], [['Quilts', 1], ['Trail guide', 2], ['Radio', 2]]])
  // A created project stays when its last plan leaves.
  assert.deepEqual(shown(withMovedPlans(body, ['d'], null)), [['Trail guide', 'trail guide', null, null], [['Quilts', 0], ['Trail guide', 3]]])
  assert.deepEqual(shown(withRenamedProject(body, 'TRAIL guide', 'Hikes')), [['Hikes', 'Hikes', null, 'Quilts'], [['Quilts', 1], ['Hikes', 3]]])
  assert.deepEqual(shown(withRenamedProject(body, 'Trail guide', 'Quilts')), [['Quilts', 'Quilts', null, 'Quilts'], [['Quilts', 4]]])
  assert.deepEqual(shown(withRenamedProject(body, 'Quilts', null)), [['Trail guide', 'trail guide', null, null], [['Trail guide', 3]]])
  assert.deepEqual(shown(withNewProject(body, 'Radio'))[1], [['Quilts', 1], ['Trail guide', 3], ['Radio', 0]])
  // The body itself is left alone, and an answer from before 2.53 has no projects.
  assert.equal(body.projects[1]!.plans, 3)
  assert.deepEqual(withMovedPlans({ plans: [{ id: 'a', project: null }] }, ['a'], 'Radio').plans, [{ id: 'a', project: 'Radio' }])
})

test('a rename covers later names from agents, follows a second rename, and ends when the name is used again', () => {
  const project = (name: string) => ({ name, plans: 1, lastUsedAt: 0, created: false })
  const saved = (planned: ReturnType<typeof planProjectChange>) => {
    assert.equal(planned.status, 'ok')
    return planned.status === 'ok' ? planned : assert.fail()
  }
  const first = saved(planProjectChange({ project: 'recipe BOX', name: 'Cook book', merge: false }, [project('Recipe box')], new Map()))
  assert.deepEqual([first.key, first.choice, [...first.renames]], ['recipe box', 'Cook book', [['recipe box', 'Cook book']]])
  assert.equal(planProject({ source: 'Recipe Box' }, first.renames), 'Cook book')
  assert.equal(planProject({ repo: 'recipe box' }, first.renames), 'Cook book')
  // The person's own choice is never renamed.
  assert.equal(planProject({ choice: 'Recipe box' }, first.renames), 'Recipe box')

  const list = [project('Cook book'), project('Trail guide')]
  assert.deepEqual(planProjectChange({ project: 'Cook book', name: 'trail guide', merge: false }, list, first.renames), { status: 'taken', name: 'Trail guide' })
  assert.deepEqual(planProjectChange({ project: 'Quilts', name: 'Any', merge: false }, list, first.renames), { status: 'missing' })
  const merged = saved(planProjectChange({ project: 'Cook book', name: 'trail guide', merge: true }, list, first.renames))
  assert.equal(merged.choice, 'Trail guide')
  assert.deepEqual([...merged.renames].sort(), [['cook book', 'Trail guide'], ['recipe box', 'Trail guide']])

  // Back to the first name: nothing may still lead away from it.
  const back = saved(planProjectChange({ project: 'Trail guide', name: 'Recipe box', merge: false }, [project('Trail guide')], merged.renames))
  for (const name of ['Recipe box', 'Cook book', 'Trail guide']) assert.equal(planProject({ source: name }, back.renames), 'Recipe box')
  // Other capitals are the same project.
  const spelled = saved(planProjectChange({ project: 'Recipe box', name: 'Recipe Box', merge: false }, [project('Recipe box')], new Map()))
  assert.equal(planProject({ source: 'recipe box' }, spelled.renames), 'Recipe Box')

  const removed = saved(planProjectChange({ project: 'Trail guide', name: null, merge: false }, [project('Trail guide')], merged.renames))
  assert.deepEqual([removed.choice, removed.renames.size], ['', 0])

  assert.equal(reclaimProject('Quilts', merged.renames), null)
  assert.equal(reclaimProject('', merged.renames), null)
  assert.deepEqual([...(reclaimProject('COOK book', merged.renames) ?? [])], [['recipe box', 'Trail guide']])
  assert.equal(merged.renames.size, 2)
})

test('a change is a project and a name, and saved renames without a name are dropped', () => {
  assert.deepEqual(projectChange({ project: ' Recipe  box', name: 'Cook book ' }), { project: 'Recipe box', name: 'Cook book', merge: false })
  assert.deepEqual(projectChange({ project: 'Recipe box', name: null, merge: true }), { project: 'Recipe box', name: null, merge: false })
  for (const body of [null, 'x', {}, { project: '', name: 'A' }, { project: 'A' }, { project: 'A', name: ' ' }, { project: 'A', name: 'No project' }]) {
    assert.ok('error' in projectChange(body), JSON.stringify(body))
  }
  assert.deepEqual([...readRenames({ a: 'B', c: 7, d: '', e: ['x'] })], [['a', 'B'], ['c', '7']])
  for (const broken of [null, 'x', ['a']]) assert.equal(readRenames(broken).size, 0)
})

test('agents hear about a renamed project and a new one, and nothing when the person chose', () => {
  const before = { projects: [{ name: 'Cook book', plans: 2, lastUsedAt: 0 }], loose: 0, renames: new Map([['recipe box', 'Cook book']]) }
  assert.match(projectHint({ named: 'Recipe box', chosen: false }, before).project_hint ?? '', /renamed the project “Recipe box” to “Cook book”/)
  const fresh = projectHint({ named: 'Quilts', chosen: false }, before)
  assert.match(fresh.project_hint ?? '', /“Quilts” is a new project/)
  assert.deepEqual(fresh.projects, ['Cook book'])
  assert.deepEqual(projectHint({ named: 'cook book', chosen: false }, before), {})
  assert.deepEqual(projectHint({ named: null, chosen: true }, before), {})
  assert.match(projectHint({ named: null, chosen: false }, before).project_hint ?? '', /names no project/)
  assert.deepEqual(projectHint({ named: 'Quilts', chosen: false }, { projects: [], loose: 0, renames: new Map() }), {})
  assert.match(projectsNote(before) ?? '', /\["Cook book"\]/)
  assert.equal(projectsNote({ projects: [], loose: 3 }), null)
})

test('a repository is named by its remote, else by its main folder', async () => {
  assert.equal(repositoryName('git@example.com:sam/recipe-box.git\n', '', '/work/copy'), 'recipe-box')
  assert.equal(repositoryName('https://example.com/sam/recipe-box/', '', '/work/copy'), 'recipe-box')
  assert.equal(repositoryName('', '/work/recipe-box/.git', '/work/tree-2'), 'recipe-box')
  assert.equal(repositoryName('', '', '/work/recipe-box'), 'recipe-box')
  const home = await realpath(await mkdtemp(join(tmpdir(), 'plan-project-git-')))
  try {
    const main = join(home, 'recipe-box')
    await mkdir(main)
    const git = (...args: string[]) => {
      const run = spawnSync('git', ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: main, encoding: 'utf8' })
      assert.equal(run.status, 0, run.stderr)
    }
    git('init', '-q')
    git('commit', '-q', '--allow-empty', '-m', 'Start')
    git('worktree', 'add', '-q', join(home, 'tree-2'))
    assert.equal(readGitSnapshot(main).repo, 'recipe-box')
    assert.equal(readGitSnapshot(join(home, 'tree-2')).repo, 'recipe-box')
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

type Row = { id: string; project?: string | null; status: string; agentConnected?: boolean; pendingCount?: number; used: number }
const read: PlanReader<Row> = { activity: planActivity, asking: openQuestions, usedAt: (row) => row.used }

test('sections: a question first, then an agent at work, then newest use, and "No project" last', () => {
  const rows: Row[] = [
    { id: 'loose', status: 'running', pendingCount: 3, used: 99 },
    { id: 'old', project: 'Quilts', status: 'running', used: 5 },
    { id: 'done', project: 'Podcast', status: 'executed', pendingCount: 2, used: 50 },
    { id: 'busy', project: 'Trail guide', status: 'running', agentConnected: true, used: 10 },
    { id: 'plain', project: 'recipe box', status: 'running', used: 20 },
    { id: 'asks', project: 'Recipe Box', status: 'running', pendingCount: 2, used: 1 },
  ]
  const groups = groupPlans(listPlans(rows, 'all', read), read)
  assert.deepEqual(groups.map((group) => group.name), ['recipe box', 'Trail guide', 'Podcast', 'Quilts', 'No project'])
  assert.deepEqual(groups[0]?.plans.map((row) => row.id), ['asks', 'plain'])
  assert.deepEqual([groups[0]?.waiting, groups[0]?.questions], [1, 2])
  // A finished run waits on nobody.
  assert.equal(groups[2]?.questions, 0)
  assert.deepEqual(projectNames(rows), ['Podcast', 'Quilts', 'recipe box', 'Trail guide'])
  // Projects without a plan come after those with one, before "No project".
  const more = groupPlans(listPlans(rows, 'all', read), read, ['Winter market', 'QUILTS'])
  assert.deepEqual(more.map((group) => [group.name, group.plans.length]).slice(-3), [['Quilts', 1], ['Winter market', 0], ['No project', 1]])
  assert.deepEqual(projectNames(rows, [{ name: 'Winter market' }, { name: 'quilts' }]), ['Podcast', 'quilts', 'recipe box', 'Trail guide', 'Winter market'])
  assert.deepEqual([sharedProject([{ project: 'Quilts' }, { project: 'quilts' }]), sharedProject([{}, { project: null }]), sharedProject([{}, { project: 'Quilts' }])], ['quilts', '', null])
  assert.deepEqual([movedText(1, 'Quilts'), movedText(3, null)], ['Plan moved to “Quilts”.', '3 plans moved to “No project”.'])
})

test('search finds plans by their project, alone or together with their text', () => {
  const documents = (title: string) => [{ seq: 1, title, source: plan(title), createdAt: null }]
  const search = (terms: string[]) =>
    searchPlans({
      query: terms.join(' '),
      terms,
      match: 'all',
      version: 'live',
      plans: [
        { planId: 'seeds', title: 'Seed swap', project: 'Community garden', url: '/plans/seeds/', documents: documents('Seed swap') },
        { planId: 'trail', title: 'Trail map', url: '/plans/trail/', documents: documents('Trail map') },
      ],
    }).plans
  assert.deepEqual(search(['garden']).map((found) => [found.planId, found.project, found.projectMatched]), [['seeds', 'Community garden', ['garden']]])
  assert.deepEqual(search(['garden', 'seed']).map((found) => found.planId), ['seeds'])
  assert.deepEqual(search(['garden', 'trail']), [])
})

test('the local service lists a plan under its project, and keeps the move after a new version, a close, and a restart', async () => {
  const home = await mkdtemp(join(tmpdir(), 'plan-project-'))
  const file = join(home, 'seeds.plan.md')
  await writeFile(file, plan('Seed swap', 'Community garden'))
  const start = () => startRegistryServer({ home, port: 0, advertise: false, openPage: async () => null })
  let server = await start()
  try {
    const serve = async () => {
      const response = await fetch(`${server.url}/api/plans`, {
        method: 'POST',
        headers: { authorization: `Bearer ${server.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ planPath: file, mode: 'watch', cwd: home }),
      })
      assert.ok(response.ok, await response.clone().text())
      return (await response.json()) as { plan?: { id: string }; id?: string }
    }
    const projects = async () => {
      const payload = (await (await fetch(`${server.url}/api/dashboard?period=day`)).json()) as DashboardPayload
      return payload.plans.map((row) => [row.status, row.project ?? null])
    }
    const move = (id: string, project: unknown) =>
      fetch(`${server.url}/api/dashboard/plans/${id}/project`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ project }),
      })
    const served = await serve()
    const id = served.plan?.id ?? served.id ?? ''
    assert.deepEqual(await projects(), [['running', 'Community garden']])

    assert.equal((await move(id, 7)).status, 400)
    assert.equal((await move('0000000000000000', 'Trail guide')).status, 404)
    assert.deepEqual(await (await move(id, ' Trail  guide ')).json(), { ok: true, project: 'Trail guide' })
    assert.deepEqual(await projects(), [['running', 'Trail guide']])

    await writeFile(file, plan('Seed swap, again', 'Greenhouse'))
    await new Promise((resolve) => setTimeout(resolve, 400))
    assert.deepEqual(await projects(), [['running', 'Trail guide']])

    await server.close()
    server = await start()
    assert.deepEqual(await projects(), [['running', 'Trail guide']])

    const closed = await fetch(`${server.url}/api/plans/${id}`, { method: 'DELETE', headers: { authorization: `Bearer ${server.token}` } })
    assert.ok(closed.ok)
    assert.deepEqual(await projects(), [['executed', 'Trail guide']])
    await serve()
    assert.deepEqual((await projects()).map(([, project]) => project), ['Trail guide', 'Trail guide'])

    // "No project" is a choice too, and moves the finished run along.
    assert.deepEqual(await (await move(id, null)).json(), { ok: true, project: null })
    assert.deepEqual((await projects()).map(([, project]) => project), [null, null])
  } finally {
    await server.close()
    await rm(home, { recursive: true, force: true })
  }
})

test('the local service renames, merges, and removes projects, also for plans served later and after a restart', async () => {
  const home = await mkdtemp(join(tmpdir(), 'plan-projects-'))
  const start = () => startRegistryServer({ home, port: 0, advertise: false, openPage: async () => null })
  let server = await start()
  try {
    const serve = async (name: string, project?: string) => {
      const file = join(home, `${name}.plan.md`)
      await writeFile(file, plan(name, project))
      const response = await fetch(`${server.url}/api/plans`, {
        method: 'POST',
        headers: { authorization: `Bearer ${server.token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ planPath: file, mode: 'watch', cwd: home }),
      })
      assert.ok(response.ok, await response.clone().text())
      const body = (await response.json()) as { plan?: { id: string }; id?: string }
      return body.plan?.id ?? body.id ?? ''
    }
    const list = async () => {
      const found = (await (await fetch(`${server.url}/api/dashboard/projects`)).json()) as ProjectList
      return [...found.projects.map((project) => [project.name, project.plans]), found.loose]
    }
    const send = (path: string, body: unknown) =>
      fetch(`${server.url}/api/dashboard/${path}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    const change = (body: unknown) => send('projects', body)

    const seeds = await serve('seeds', 'Community garden')
    await serve('beds', 'Community garden')
    await serve('trail', 'Trail guide')
    await serve('party')
    assert.deepEqual(await list(), [['Community garden', 2], ['Trail guide', 1], 1])

    assert.equal((await change({ project: 'Community garden' })).status, 400)
    assert.equal((await change({ project: 'Quilts', name: 'Any' })).status, 404)
    assert.deepEqual(await (await change({ project: 'community garden', name: 'Greenhouse' })).json(), { ok: true, name: 'Greenhouse', plans: 2 })
    await serve('compost', 'Community Garden')
    assert.deepEqual(await list(), [['Greenhouse', 3], ['Trail guide', 1], 1])

    await server.close()
    server = await start()
    await serve('tools', 'Community garden')
    assert.deepEqual(await list(), [['Greenhouse', 4], ['Trail guide', 1], 1])

    const taken = await change({ project: 'Trail guide', name: 'greenhouse' })
    assert.equal(taken.status, 409)
    assert.equal(((await taken.json()) as { name: string }).name, 'Greenhouse')
    assert.equal((await change({ project: 'Trail guide', name: 'greenhouse', merge: true })).status, 200)
    assert.deepEqual(await list(), [['Greenhouse', 5], 1])

    // The person uses the old name again, so agents that write it mean it from now on.
    assert.equal((await send(`plans/${seeds}/project`, { project: 'Community garden' })).status, 200)
    await serve('paths', 'Community garden')
    assert.deepEqual(await list(), [['Community garden', 2], ['Greenhouse', 4], 1])

    assert.deepEqual(await (await change({ project: 'Greenhouse', name: null })).json(), { ok: true, name: null, plans: 4 })
    assert.deepEqual(await list(), [['Community garden', 2], 5])
    await serve('frames', 'Greenhouse')
    assert.deepEqual(await list(), [['Community garden', 2], ['Greenhouse', 1], 5])

    // A project made here stays without a plan, also after a restart, and every dashboard answer lists it.
    const create = (name: unknown) =>
      fetch(`${server.url}/api/dashboard/projects`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) })
    assert.equal((await create('')).status, 400)
    const inUse = await create('greenhouse')
    assert.deepEqual([inUse.status, ((await inUse.json()) as { name: string }).name], [409, 'Greenhouse'])
    const made = await create(' Winter  market ')
    assert.deepEqual([made.status, await made.json()], [201, { ok: true, name: 'Winter market' }])
    await server.close()
    server = await start()
    assert.deepEqual(await list(), [['Community garden', 2], ['Greenhouse', 1], ['Winter market', 0], 5])
    const payload = (await (await fetch(`${server.url}/api/dashboard?period=day`)).json()) as { projects: ProjectList['projects'] }
    assert.deepEqual(payload.projects.at(-1), { name: 'Winter market', plans: 0, lastUsedAt: null, created: true })

    // Several plans move together. Ids that are not plans are left out, and only those are an error.
    const extra = await serve('soil', 'Greenhouse')
    assert.equal((await send('projects/plans', { plans: [], project: null })).status, 400)
    assert.equal((await send('projects/plans', { plans: ['0000000000000000'], project: null })).status, 404)
    const movedPlans = await send('projects/plans', { plans: [extra, '0000000000000000', seeds], project: 'Winter market' })
    assert.deepEqual(await movedPlans.json(), { ok: true, project: 'Winter market', plans: [extra, seeds] })
    assert.deepEqual(await list(), [['Community garden', 1], ['Greenhouse', 1], ['Winter market', 2], 5])
    assert.equal((await send('projects/plans', { plans: [extra, seeds], project: null })).status, 200)
    assert.equal((await change({ project: 'Winter market', name: 'Spring market' })).status, 200)
    assert.deepEqual(await list(), [['Community garden', 1], ['Greenhouse', 1], ['Spring market', 0], 7])
    assert.deepEqual(await (await change({ project: 'Spring market', name: null })).json(), { ok: true, name: null, plans: 0 })
    assert.deepEqual(await list(), [['Community garden', 1], ['Greenhouse', 1], 7])
  } finally {
    await server.close()
    await rm(home, { recursive: true, force: true })
  }
})
