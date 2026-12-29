import { agentSeenAgo } from './agentPresence'
import { lastUsedAt, openQuestions, planActivity } from './dashboard'
import {
  DASHBOARD_TABS,
  durationPhrase,
  EMPTY_PLANS_HINT,
  emptyPlansText,
  formatDuration,
  formatWhen,
  groupPlans,
  listPlans,
  movedText,
  NEW_PROJECT_TEXT,
  outcomeLabel,
  phasesText,
  planPlace,
  planSummary,
  plansText,
  projectNames,
  questionsText,
  rangeText,
  projectUseText,
  readGrouping,
  removeProjectText,
  renameProjectText,
  ringFraction,
  saveGrouping,
  sharedProject,
  summaryFacts,
  usedAgo,
} from './dashboardFormat'
import { hideBarsOnScroll } from './hideBars'
import { PROJECT_NAME_LIMIT } from './planProject'
import { dragPlans } from './dashboardDrag'
import { withMovedPlans, withNewProject, withRenamedProject } from './projectEdits'
import { bottomSheet, DASHBOARD_ICONS, GROUP_ROWS_SHOWN, keepDismissOffRows, phaseBar, placePopover, progressRing, rowClicks, ROWS_SHOWN, rowsStill } from './dashboardRows'
import { rowSkeletonHtml, searchSkeletonHtml } from './dashboardLoading'
import {
  highlightParts,
  hitHref,
  hitWhere,
  planOpenUrl,
  SEARCH_MIN_TYPED,
  SEARCH_THROTTLE_MS,
  searchSummary,
  throttle,
  versionLabel,
} from './dashboardSearchView'

/** Browser runtime for the plan dashboard. Loopback and the Start route share it. */
export function dashboardClientScript(apiPath: string): string {
  return `    (() => {
      const apiPath = ${JSON.stringify(apiPath)};
      if (window.__livingPlanDashboardTimer) clearInterval(window.__livingPlanDashboardTimer);
      const stats = document.getElementById('stats');
      const status = document.getElementById('status');
      const notice = document.getElementById('notice');
      const periodButtons = Array.from(document.querySelectorAll('[data-period]'));
      const tabButtons = Array.from(document.querySelectorAll('.dash-tab[data-filter]'));
      const statusChoices = Array.from(document.querySelectorAll('input[name="dash-status"]'));
      const optionsButton = document.getElementById('options');
      const list = document.getElementById('plans');
      const listHead = document.getElementById('list-head');
      const rows = document.getElementById('rows');
      const empty = document.getElementById('empty');
      const more = document.getElementById('more');
      const refreshButton = document.getElementById('refresh');
      const lastUsedAt = (${lastUsedAt.toString()});
      const openQuestions = (${openQuestions.toString()});
      const planActivity = (${planActivity.toString()});
      const agentSeenAgo = (${agentSeenAgo.toString()});
      const durationPhrase = (${durationPhrase.toString()});
      const emptyPlansText = (${emptyPlansText.toString()});
      const formatDuration = (${formatDuration.toString()});
      const formatWhen = (${formatWhen.toString()});
      const groupPlans = (${groupPlans.toString()});
      const plansText = (${plansText.toString()});
      const projectNames = (${projectNames.toString()});
      const readGrouping = (${readGrouping.toString()});
      const saveGrouping = (${saveGrouping.toString()});
      const listPlans = (${listPlans.toString()});
      const outcomeLabel = (${outcomeLabel.toString()});
      const phasesText = (${phasesText.toString()});
      const phaseBar = (${phaseBar.toString()});
      const planPlace = (${planPlace.toString()});
      const planSummary = (${planSummary.toString()});
      const progressRing = (${progressRing.toString()});
      const questionsText = (${questionsText.toString()});
      const rangeText = (${rangeText.toString()});
      const ringFraction = (${ringFraction.toString()});
      const summaryFacts = (${summaryFacts.toString()});
      const usedAgo = (${usedAgo.toString()});
      const placePopover = (${placePopover.toString()});
      const keepDismissOffRows = (${keepDismissOffRows.toString()});
      const movedText = (${movedText.toString()});
      const sharedProject = (${sharedProject.toString()});
      const withMovedPlans = (${withMovedPlans.toString()});
      const withRenamedProject = (${withRenamedProject.toString()});
      const withNewProject = (${withNewProject.toString()});
      const dragPlans = (${dragPlans.toString()});
      const projectUseText = (${projectUseText.toString()});
      const removeProjectText = (${removeProjectText.toString()});
      const renameProjectText = (${renameProjectText.toString()});
      const bottomSheet = (${bottomSheet.toString()});
      const rowsStill = (${rowsStill.toString()});
      const rowClick = (${rowClicks.toString()})();
      const chevron = ${JSON.stringify(DASHBOARD_ICONS.chevron)};
      const openIcon = ${JSON.stringify(DASHBOARD_ICONS.open)};
      const moveIcon = ${JSON.stringify(DASHBOARD_ICONS.move)};
      const checkIcon = ${JSON.stringify(DASHBOARD_ICONS.check)};
      const nextIcon = ${JSON.stringify(DASHBOARD_ICONS.next)};
      const menuIcon = ${JSON.stringify(DASHBOARD_ICONS.menu)};
      const removeIcon = ${JSON.stringify(DASHBOARD_ICONS.remove)};
      const tabFilters = ${JSON.stringify(DASHBOARD_TABS.map((tab) => tab.id))};
      const rowsShown = ${JSON.stringify(ROWS_SHOWN)};
      const groupRowsShown = ${JSON.stringify(GROUP_ROWS_SHOWN)};
      const rowSkeleton = ${JSON.stringify(rowSkeletonHtml())};
      const periodPhrase = { day: 'today', week: 'this week', month: 'this month' };
      let period = 'day';
      let filter = 'all';
      let latest = null;
      let motion = 'enter';
      // The one open row, by plan id, and whether "Show more" was pressed.
      let openPlan = null;
      let showAll = false;
      // The project sections: on or off, the collapsed ones, and the ones "Show more" was pressed in.
      const groupProjects = document.getElementById('group-projects');
      let grouping = readGrouping();
      let fullGroups = new Set();
      groupProjects.checked = grouping.on;
      // The ids of the selected plans. Null while no selection is on.
      let selection = null;
      // True once real rows replaced the skeleton. Until then a failed read shows Try again.
      let painted = false;
      // A read that answered and has not been painted yet. Its paint ends the loading state.
      let awaitingPaint = false;
      let refreshToken = 0;

      const initial = new URLSearchParams(window.location.search).get('period');
      if (initial === 'day' || initial === 'week' || initial === 'month') period = initial;

      function text(tag, className, value) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (value != null) node.textContent = value;
        return node;
      }

      function safeUrl(value) {
        try {
          const url = new URL(value);
          if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
          return url.href;
        } catch (error) {
          return '';
        }
      }

      const activityLabel = { active: 'Active', idle: 'Idle', executed: 'Executed', interrupted: 'Interrupted' };

      // Label and value rows: the activity numbers.
      function factList(entries) {
        const node = text('dl', 'dash-facts');
        for (const entry of entries) {
          const row = document.createElement('div');
          row.append(text('dt', '', entry[0]), text('dd', '', entry[1]));
          node.append(row);
        }
        return node;
      }

      // A trusted icon string from src/dashboardRows.ts in its own span.
      function icon(className, svg) {
        const node = text('span', className);
        node.setAttribute('aria-hidden', 'true');
        node.innerHTML = svg;
        return node;
      }

      // The plan page. Empty for a finished plan, which has none to open.
      function openUrl(record) {
        return record.status === 'running' ? safeUrl(record.url || '') : '';
      }

      // The row's click changes it, also the one a press of Space sends.
      function rowCheck(id, name) {
        const node = text('span', 'dash-check');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = selection.includes(id);
        box.dataset.focus = 'check';
        box.setAttribute('aria-label', 'Select ' + name);
        node.append(box);
        return node;
      }

      // One line per plan: ring, title, questions, phases, last used.
      function rowHead(record, open, bodyId) {
        const activity = planActivity(record);
        const asking = openQuestions(record);
        const now = Date.now();
        const used = usedAgo(lastUsedAt(record, now), now);
        const head = text('div', 'dash-row-head');
        const name = record.title || 'Untitled plan';
        // The name opens the plan. A finished plan has no page to open, so its name is plain text.
        const site = selection ? '' : openUrl(record);
        const title = text('span', 'dash-row-title', site ? null : name);
        if (site) {
          const link = text('a', '', name);
          link.href = site;
          link.dataset.focus = 'title';
          title.append(link);
        }
        const titleSpace = text('div', 'dash-row-name');
        titleSpace.append(title);
        const toggle = text('button', 'dash-chevron');
        toggle.type = 'button';
        toggle.dataset.focus = 'toggle';
        toggle.setAttribute('aria-label', 'Details for ' + name);
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        toggle.setAttribute('aria-controls', bodyId);
        toggle.innerHTML = chevron;
        const ask = text('span', 'dash-row-ask');
        if (asking > 0) ask.append(text('span', 'dash-ask', questionsText(asking)));
        const when = text('span', 'dash-row-when', used);
        if (used !== 'Now') when.append(text('span', 'dash-wide', ' ago'));
        head.append(
          selection ? rowCheck(record.id, name) : icon('dash-ring', progressRing(activity, asking, ringFraction(record))),
          titleSpace,
          ask,
          text('span', 'dash-row-phases', phasesText(record)),
          when,
          text('span', 'dash-sr', activityLabel[activity]),
          toggle,
        );
        return head;
      }

      // An open row's summary: the phase bar with its counts, then a few quiet lines.
      function summaryBlock(record) {
        const activity = planActivity(record);
        const asking = openQuestions(record);
        const place = planPlace(record);
        const summary = planSummary(record, {
          phases: phasesText(record),
          asking,
          agentSeen: agentSeenAgo(record.agentSeenAt),
          verdict: outcomeLabel(record.outcome),
          started: formatWhen(record.startedAt),
          duration: durationPhrase(record.status, formatDuration(record.durationMs)),
          folder: place.folder,
          file: place.file,
        });
        const node = text('div', 'dash-summary');
        node.innerHTML = phaseBar(activity, asking, record.phaseDone, record.phaseTotal, record.completionState === 'in_progress');
        const counts = text('p', 'dash-counts');
        counts.append(text('span', '', summary.phases), text('span', '', summary.answers));
        const quiet = text('div', 'dash-quiet');
        for (const line of summary.lines) quiet.append(text('p', '', line));
        if (summary.place) quiet.append(text('p', 'dash-place', summary.place));
        node.append(counts, quiet);
        return node;
      }

      // An icon is a button's whole face, so its name is the label and the tooltip.
      function iconAction(tag, className, label, svg) {
        const node = text(tag, className);
        node.innerHTML = svg;
        node.title = label;
        node.setAttribute('aria-label', label);
        return node;
      }

      // Open plan at one end, Delete alone at the other. A finished plan has no page to open.
      function rowActions(record) {
        const node = text('div', 'dash-row-actions');
        const site = openUrl(record);
        if (site) {
          const link = iconAction('a', 'plan-btn plan-btn-primary', 'Open plan', openIcon);
          link.href = site;
          link.dataset.focus = 'open';
          node.append(link);
        }
        if (record.id) {
          const move = iconAction('button', 'plan-btn plan-btn-secondary', 'Move to project', moveIcon);
          move.type = 'button';
          move.dataset.focus = 'move';
          move.addEventListener('click', () => askMove([record.id]));
          node.append(move);
          const remove = iconAction('button', 'dash-delete', 'Delete', removeIcon);
          remove.type = 'button';
          remove.dataset.focus = 'delete';
          remove.addEventListener('click', () => askDelete(record));
          node.append(remove);
        }
        return node;
      }

      function renderRow(record) {
        const open = openPlan === record.id;
        const row = text('li', 'dash-row');
        row.dataset.plan = record.id;
        if (openQuestions(record) > 0) row.dataset.asking = '';
        if (open) row.dataset.open = '';
        if (selection && selection.includes(record.id)) row.dataset.selected = '';
        const fold = text('div', 'dash-row-fold');
        fold.id = 'dash-plan-' + record.id;
        const clip = text('div', 'dash-row-clip');
        if (open) clip.append(rowBody(record));
        fold.append(clip);
        row.append(rowHead(record, open, fold.id), fold);
        row.addEventListener('click', (event) => {
          if (event.defaultPrevented) return;
          if (selection) return toggleSelected(record.id);
          rowClick(event, row, () => toggleRow(record.id));
        });
        return row;
      }

      // A project's section head. Collapsed, it still says how many questions wait inside.
      function renderGroup(group, open) {
        const head = text('li', 'dash-group');
        head.dataset.plan = 'group:' + group.key;
        head.dataset.project = group.key;
        const toggle = text('button', 'dash-group-toggle');
        toggle.type = 'button';
        toggle.dataset.focus = 'group';
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        const count = text('span', 'dash-group-count', String(group.plans.length));
        count.setAttribute('aria-hidden', 'true');
        toggle.append(text('span', 'dash-group-name', group.name), count, text('span', 'dash-sr', plansText(group.plans.length)));
        if (!open && group.questions > 0) toggle.append(text('span', 'dash-ask', questionsText(group.questions)));
        toggle.append(icon('dash-group-chevron', chevron));
        toggle.addEventListener('click', (event) => {
          if (!event.defaultPrevented) toggleGroup(group.key);
        });
        const heading = document.createElement('h2');
        heading.append(toggle);
        head.append(heading);
        if (group.key) {
          head.dataset.menu = '';
          const menu = iconAction('button', 'dash-group-menu', 'Menu for ' + group.name, menuIcon);
          menu.type = 'button';
          menu.dataset.focus = 'group-menu';
          menu.setAttribute('aria-haspopup', 'menu');
          menu.setAttribute('aria-expanded', 'false');
          menu.addEventListener('pointerdown', () => {
            projectMenuPressed = projectMenu.matches(':popover-open') && projectMenuButton === menu;
          });
          menu.addEventListener('click', (event) => {
            // The press closed the open menu already, so its click must not open it again.
            if (event.detail === 0 || !projectMenuPressed) openProjectMenu(menu, group.name);
          });
          head.append(menu);
        }
        return head;
      }

      function renderGroupEmpty(group) {
        const elsewhere = ((latest && latest.projects) || []).some((project) => project.name.toLowerCase() === group.key && project.plans > 0);
        const item = text('li', 'dash-group-empty', elsewhere ? 'No plans in this period. ' : 'No plans yet. ');
        item.dataset.plan = 'empty:' + group.key;
        item.append(text('span', 'dash-mouse-only', 'Drag a plan here.'), text('span', 'dash-touch-only', 'Hold a plan, then drag it here.'));
        return item;
      }

      async function toggleGroup(key) {
        await rowsStill(rows);
        const closed = grouping.closed.includes(key);
        grouping = { ...grouping, closed: closed ? grouping.closed.filter((other) => other !== key) : [...grouping.closed, key] };
        saveGrouping(grouping);
        if (latest) drawRows(latest);
      }

      // The "Show more" of one section. Its plans with a question already show.
      function renderGroupMore(group, hidden) {
        const item = text('li', 'dash-group-more');
        item.dataset.plan = 'more:' + group.key;
        const button = text('button', 'plan-btn plan-btn-secondary', 'Show ' + hidden + ' more');
        button.type = 'button';
        button.dataset.focus = 'more';
        button.setAttribute('aria-label', 'Show ' + hidden + ' more in ' + group.name);
        button.addEventListener('click', async () => {
          await rowsStill(rows);
          const last = item.previousElementSibling;
          fullGroups.add(group.key);
          if (latest) drawRows(latest);
          // The button is gone. Continue from the first row it added.
          const next = last && last.nextElementSibling;
          if (next) next.querySelector('.dash-row-head a, .dash-row-head button').focus({ preventScroll: true });
        });
        item.append(button);
        return item;
      }

      function rowBody(record) {
        const body = text('div', 'dash-row-body');
        body.append(summaryBlock(record), rowActions(record));
        return body;
      }

      // One row is open at a time. The rows change in place, so their transitions run, and a click
      // midway turns them around from where they are.
      function toggleRow(id) {
        const last = openPlan;
        openPlan = last === id ? null : id;
        if (last !== null) foldRow(last);
        if (openPlan !== null) foldRow(openPlan);
      }

      function foldRow(id) {
        const row = rows.querySelector('[data-plan="' + CSS.escape(id) + '"]');
        const record = latest && latest.plans.find((plan) => plan.id === id);
        if (!row || !record) return;
        // Its entrance is over. What it leaves behind would read as a change on the next poll.
        row.className = 'dash-row';
        row.removeAttribute('style');
        const open = openPlan === id;
        const clip = row.querySelector('.dash-row-clip');
        if (open && !clip.firstChild) clip.append(rowBody(record));
        row.dataset.open = open ? '' : 'closing';
        row.querySelector('.dash-chevron').setAttribute('aria-expanded', open ? 'true' : 'false');
        clip.querySelector('.dash-row-actions').inert = !open;
        if (open) drawn.set(row, row.outerHTML);
        else endFold(row);
      }

      // A closing row that has stopped moving drops its contents and its open layout.
      function endFold(row) {
        if (row.dataset.open !== 'closing' || row.querySelector('.dash-row-fold').getAnimations().length > 0) return;
        delete row.dataset.open;
        row.querySelector('.dash-row-clip').replaceChildren();
        drawn.set(row, row.outerHTML);
      }
      for (const name of ['transitionend', 'transitioncancel']) {
        rows.addEventListener(name, (event) => {
          if (event.target.classList.contains('dash-row-fold')) endFold(event.target.closest('.dash-row'));
        });
      }

      // The rows as last drawn, so a poll that changes nothing leaves the page alone.
      const drawn = new WeakMap();

      // Replace only the rows that changed, and put focus back where it was.
      function setRows(next, animated) {
        const held = document.activeElement;
        const heldRow = held && held.closest ? held.closest('.dash-rows > li') : null;
        const before = Array.from(rows.children);
        const kept = new Map(before.map((node) => [node.dataset.plan, node]));
        const nodes = next.map((node) => {
          const html = node.outerHTML;
          const old = kept.get(node.dataset.plan);
          if (old && !animated && drawn.get(old) === html) return old;
          drawn.set(node, html);
          return node;
        });
        if (nodes.length === before.length && nodes.every((node, index) => node === before[index])) return;
        rows.replaceChildren(...nodes);
        followProjectMenu();
        if (!heldRow || document.activeElement === held) return;
        const target = rows.querySelector('[data-plan="' + CSS.escape(heldRow.dataset.plan || '') + '"] [data-focus="' + held.dataset.focus + '"]');
        if (target) target.focus({ preventScroll: true });
      }

      // Confirmation dialog for Delete. Same look as the hosted dashboard's alert dialog.
      const confirmDialog = document.getElementById('delete-dialog');
      const confirmName = document.getElementById('delete-dialog-name');
      const confirmError = document.getElementById('delete-dialog-error');
      const confirmButton = document.getElementById('delete-dialog-confirm');
      const cancelButton = document.getElementById('delete-dialog-cancel');
      let confirming = null;
      let deleting = false;

      function askDelete(record) {
        confirming = record;
        confirmName.textContent = record.title || 'Untitled plan';
        confirmError.hidden = true;
        confirmButton.disabled = false;
        cancelButton.disabled = false;
        confirmButton.textContent = 'Delete';
        confirmDialog.showModal();
        cancelButton.focus();
      }

      cancelButton.addEventListener('click', () => confirmDialog.close());
      confirmDialog.addEventListener('cancel', (event) => {
        if (deleting) event.preventDefault();
      });
      closeOnPressOutside(confirmDialog, () => !deleting);
      bottomSheet(confirmDialog, () => !deleting);
      confirmButton.addEventListener('click', async () => {
        if (!confirming || deleting) return;
        const record = confirming;
        deleting = true;
        confirmButton.disabled = true;
        cancelButton.disabled = true;
        confirmButton.textContent = 'Deleting…';
        const ok = await deletePlan(record);
        deleting = false;
        if (ok) {
          confirmDialog.close();
          return;
        }
        confirmButton.disabled = false;
        cancelButton.disabled = false;
        confirmButton.textContent = 'Delete';
        confirmError.hidden = false;
      });

      // Hide a plan from the dashboard. The service keeps its rows and files. False when the request failed.
      async function deletePlan(record) {
        try {
          const response = await fetch('/api/dashboard/plans/' + encodeURIComponent(record.id), { method: 'DELETE' });
          if (!response.ok) throw new Error('Request failed');
        } catch (error) {
          return false;
        }
        if (latest && Array.isArray(latest.plans)) {
          motion = 'filter';
          paint({ ...latest, plans: latest.plans.filter((plan) => plan.id !== record.id) });
        }
        refresh();
        return true;
      }

      // Move to project: a tap on a project moves the plan at once, or a new name is typed.
      const moveDialog = document.getElementById('move-dialog');
      const movePlan = document.getElementById('move-dialog-plan');
      const moveList = document.getElementById('move-dialog-list');
      const moveForm = document.getElementById('move-dialog-form');
      const moveName = document.getElementById('move-dialog-name');
      const moveError = document.getElementById('move-dialog-error');
      // The ids the dialog asks about.
      let movingPlans = [];
      let moveBusy = false;

      function askMove(ids) {
        movingPlans = ids;
        movePlan.textContent = nameOf(ids);
        moveName.value = '';
        moveError.hidden = true;
        moveError.textContent = ids.length === 1 ? 'Could not move the plan. Try again.' : 'Could not move the plans. Try again.';
        const current = sharedProject(plansOf(ids));
        moveList.replaceChildren(
          ...[...projectNames((latest && latest.plans) || [], (latest && latest.projects) || []), ''].map((name) => {
            const choice = text('button', '', name || 'No project');
            choice.type = 'button';
            if (name.toLowerCase() === current) {
              choice.setAttribute('aria-current', 'true');
              choice.append(icon('', checkIcon));
            }
            choice.addEventListener('click', () => sendMove(name));
            return choice;
          }),
        );
        moveDialog.showModal();
      }

      async function sendMove(name) {
        if (moveBusy) return;
        moveBusy = true;
        moveError.hidden = true;
        const ok = await movePlans(movingPlans, name, () => moveDialog.close());
        moveBusy = false;
        moveError.hidden = ok;
      }

      // Empty is "No project". False when the request failed.
      async function movePlans(ids, name, beforePaint) {
        let moved = null;
        try {
          const response = await fetch('/api/dashboard/projects/plans', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ plans: ids, project: name || null }),
          });
          if (response.ok) moved = await response.json();
        } catch (error) {
          // Told by the caller.
        }
        // None moved when another tab deleted them a moment ago.
        if (!moved || moved.plans.length === 0) return false;
        // Show where they went, also when that section was collapsed or cut short.
        const key = (moved.project || '').toLowerCase();
        grouping = { ...grouping, closed: grouping.closed.filter((other) => other !== key) };
        fullGroups.add(key);
        saveGrouping(grouping);
        // The selection is done when its plans moved. A drag of another plan leaves it.
        if (selection && selection.some((id) => ids.includes(id))) selection = null;
        await rowsStill(rows);
        if (beforePaint) beforePaint();
        if (latest) paint(withMovedPlans(latest, moved.plans, moved.project));
        refresh();
        toast(movedText(moved.plans.length, moved.project));
        return true;
      }

      moveForm.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = moveName.value.trim();
        if (name) sendMove(name);
        else moveName.focus();
      });
      document.getElementById('move-dialog-cancel').addEventListener('click', () => moveDialog.close());
      // The row can be drawn again while the dialog is open. Then the browser has no button to give the focus back to.
      moveDialog.addEventListener('close', () => {
        // The closed dialog can still hold the focus for a moment.
        const held = document.activeElement;
        // So can the bar's button, which is gone after a move.
        if (held && held !== document.body && !moveDialog.contains(held) && held.getClientRects().length > 0) return;
        const row = rows.querySelector('[data-plan="' + CSS.escape(movingPlans[0] || '') + '"]');
        // The row's own button when it is open. Otherwise what is always on the row.
        const button = row && (row.querySelector('[data-focus="move"]') || row.querySelector('[data-focus="check"], [data-focus="toggle"]'));
        (button || optionsButton).focus({ preventScroll: true });
      });
      closeOnPressOutside(moveDialog, () => true);
      bottomSheet(moveDialog, () => !moveBusy);

      // The dialog's own edge and the drawer's handle are not outside, and neither is a press that
      // starts in a field and ends beside the dialog.
      function closeOnPressOutside(dialog, mayClose) {
        let started = false;
        const outside = (event) => {
          const box = dialog.getBoundingClientRect();
          return event.target === dialog && (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom);
        };
        dialog.addEventListener('pointerdown', (event) => {
          started = outside(event);
        });
        dialog.addEventListener('click', (event) => {
          if (started && outside(event) && mayClose()) dialog.close();
          started = false;
        });
      }

      // A section's menu: one popover, put under the button that opened it.
      const projectMenu = document.getElementById('project-menu');
      const projectMenuItems = Array.from(projectMenu.querySelectorAll('button'));
      let projectMenuFor = '';
      let projectMenuButton = null;
      let projectMenuPressed = false;
      function openProjectMenu(button, project) {
        projectMenuFor = project;
        projectMenuButton = button;
        placePopover(button, projectMenu, false);
        projectMenu.showPopover();
        button.setAttribute('aria-expanded', 'true');
        projectMenuItems[0].focus({ preventScroll: true });
      }
      // A new drawing of the rows can move the section, or replace its button. The open menu goes along.
      function followProjectMenu() {
        if (!projectMenu.matches(':popover-open')) return;
        const button = groupMenuButton(projectMenuFor);
        if (!button) {
          projectMenuButton = null;
          projectMenu.hidePopover();
          return;
        }
        projectMenuButton = button;
        button.setAttribute('aria-expanded', 'true');
        placePopover(button, projectMenu, false);
      }
      function groupMenuButton(project) {
        return rows.querySelector('[data-plan="' + CSS.escape('group:' + project.toLowerCase()) + '"] .dash-group-menu');
      }
      projectMenu.addEventListener('beforetoggle', (event) => {
        if (event.newState === 'closed' && projectMenuButton) projectMenuButton.setAttribute('aria-expanded', 'false');
      });
      projectMenu.addEventListener('toggle', (event) => {
        if (event.newState !== 'closed') return;
        // The browser gives the focus back to the button that opened the menu, which a new drawing can
        // have replaced. The hidden item can still hold the focus for a moment.
        const held = document.activeElement;
        if (!held || held === document.body || projectMenu.contains(held)) (projectMenuButton || optionsButton).focus({ preventScroll: true });
      });
      projectMenu.addEventListener('keydown', (event) => {
        const at = projectMenuItems.indexOf(document.activeElement);
        const count = projectMenuItems.length;
        const to = { ArrowDown: (at + 1) % count, ArrowUp: (at + count - 1) % count, Home: 0, End: count - 1 }[event.key];
        if (to !== undefined) {
          event.preventDefault();
          projectMenuItems[to].focus();
        } else if (event.key === 'Tab') projectMenu.hidePopover();
      });
      for (const item of projectMenuItems) {
        item.addEventListener('click', () => {
          projectMenu.hidePopover();
          openProjects({ view: item.dataset.view, project: projectMenuFor });
        });
      }

      // The list of projects, and one project to rename, merge, or remove. The hosted dashboard
      // draws the same views in src/routes/ManageProjects.tsx.
      const projectsDialog = document.getElementById('projects-dialog');
      let projectsStart = null;
      let projectsAt = null;
      let projectList = null;
      let projectsUnread = false;
      let projectsBusy = false;
      // The change itself is on its way. The list that is read after it does not keep the dialog open.
      let projectsSending = false;
      let projectsError = '';
      let typedName = '';
      // What the server said another project has: the text that was sent, and that project's name.
      let takenName = null;
      // Whose menu gets the focus when the dialog closes. Empty is the options button.
      let managedProject = '';
      // A read or a request that a closed and opened dialog left behind must not draw in the new one.
      let projectsTurn = 0;

      function openProjects(view) {
        projectsTurn += 1;
        projectsStart = view;
        projectList = null;
        projectsUnread = false;
        projectsBusy = false;
        projectsSending = false;
        managedProject = view.project || '';
        typedName = view.project || '';
        takenName = null;
        showProjects(view);
        projectsDialog.showModal();
        focusProjects();
        readProjects();
      }

      function showProjects(view) {
        projectsAt = view;
        projectsError = '';
        drawProjects();
        if (projectsDialog.open) focusProjects();
      }

      // The name field on a computer. On a phone that would open the keyboard over the drawer.
      function focusProjects() {
        const field = projectsDialog.querySelector('input');
        if (field && !window.matchMedia('(max-width: 720px)').matches) {
          field.focus();
          field.select();
        } else projectsDialog.querySelector('h2').focus();
      }

      function leaveProject() {
        if (projectsStart.view === 'list') showProjects({ view: 'list' });
        else projectsDialog.close();
      }

      async function readProjects() {
        const turn = projectsTurn;
        projectsUnread = false;
        let found = null;
        try {
          const response = await fetch('/api/dashboard/projects', { cache: 'no-store', signal: AbortSignal.timeout(20000) });
          if (response.ok) found = await response.json();
        } catch (error) {
          // Told below.
        }
        if (turn !== projectsTurn) return;
        if (found) projectList = found;
        else projectsUnread = true;
        drawProjects();
      }

      async function sendProject(project, name, merge) {
        if (projectsBusy) return;
        const turn = projectsTurn;
        projectsBusy = true;
        projectsSending = true;
        projectsError = '';
        drawProjects();
        let response = null;
        let saved = null;
        try {
          response = await fetch('/api/dashboard/projects', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ project, name, merge }),
            signal: AbortSignal.timeout(20000),
          });
          if (response.ok) saved = await response.json();
          else if (response.status === 409) takenName = { typed: name, name: (await response.json()).name };
        } catch (error) {
          response = null;
        }
        projectsSending = false;
        if (saved) await projectChanged(project, saved.name);
        if (turn !== projectsTurn) return;
        if (saved) {
          if (managedProject) managedProject = saved.name || '';
          if (projectsStart.view === 'list') await readProjects();
          projectsBusy = false;
          if (turn === projectsTurn && projectsDialog.open) leaveProject();
          return;
        }
        // A name that another project has offers the merge.
        if (response && response.status === 409) projectsError = '';
        else if (response && response.status === 404) {
          projectsError = 'This project is not in use any more.';
          await readProjects();
        } else if (response && response.status === 400) projectsError = 'A project cannot have this name.';
        else projectsError = name === null ? 'Could not remove the project. Try again.' : 'Could not rename the project. Try again.';
        projectsBusy = false;
        drawProjects();
      }

      // Show it at once. The next read confirms it.
      async function projectChanged(project, name) {
        const from = project.toLowerCase();
        const to = (name || '').toLowerCase();
        grouping = { ...grouping, closed: grouping.closed.filter((key) => key !== from && key !== to) };
        saveGrouping(grouping);
        await rowsStill(rows);
        if (latest) {
          paint(withRenamedProject(latest, project, name));
        }
        refresh();
      }

      function projectButton(className, label, act) {
        const node = text('button', className, label);
        node.type = 'button';
        node.dataset.part = label;
        node.addEventListener('click', act);
        return node;
      }

      function projectHeading(value) {
        const node = text('h2', '', value);
        node.id = 'projects-dialog-title';
        node.tabIndex = -1;
        return node;
      }

      function errorLine(value) {
        const node = text('p', 'dash-move-error', value);
        node.setAttribute('role', 'alert');
        return node;
      }

      const secondary = 'plan-btn plan-btn-secondary';
      const primary = 'plan-btn plan-btn-primary';

      function projectListView() {
        const nodes = [projectHeading('Projects')];
        const actions = text('div', 'dash-move-actions');
        if (projectList && projectList.projects.length > 0) {
          const list = text('div', 'dash-projects');
          list.setAttribute('role', 'group');
          list.setAttribute('aria-label', 'Projects');
          for (const project of projectList.projects) {
            const button = projectButton('', null, () => {
              typedName = project.name;
              showProjects({ view: 'edit', project: project.name });
            });
            button.dataset.part = 'project:' + project.name;
            const lines = document.createElement('span');
            lines.append(
              text('strong', '', project.name),
              text('small', '', projectUseText(plansText(project.plans), project.lastUsedAt === null ? '' : usedAgo(project.lastUsedAt, Date.now()))),
            );
            button.append(lines, icon('', nextIcon));
            list.append(button);
          }
          nodes.push(list);
          const loose = projectList.loose;
          if (loose > 0) nodes.push(text('p', 'dash-move-note', loose === 1 ? '1 plan has no project.' : loose + ' plans have no project.'));
        } else if (projectList) nodes.push(text('p', 'dash-move-note', 'There are no projects yet.'));
        else if (!projectsUnread) {
          const waiting = text('p', 'dash-move-note', 'Loading projects…');
          waiting.setAttribute('role', 'status');
          nodes.push(waiting);
        }
        if (projectsUnread) {
          nodes.push(errorLine('Could not read the projects.'));
          actions.append(projectButton(primary, 'Try again', () => readProjects()));
        }
        actions.append(projectButton(secondary, 'Close', () => projectsDialog.close()));
        if (projectList && !projectsUnread) {
          const add = () => {
            typedName = '';
            showProjects({ view: 'new' });
          };
          actions.append(projectButton(primary, 'New project', add));
        }
        nodes.push(actions);
        return nodes;
      }

      function newView() {
        const form = text('form', 'dash-edit-project');
        const label = text('label', '', 'Name');
        label.htmlFor = 'projects-dialog-name';
        const field = projectField();
        const note = text('p', 'dash-move-note', ${JSON.stringify(NEW_PROJECT_TEXT)});
        note.id = 'projects-dialog-note';
        const actions = text('div', 'dash-move-actions');
        const save = text('button', primary, 'Create');
        save.type = 'submit';
        save.dataset.part = 'save';
        const typed = () => typedName.replace(/\\s+/g, ' ').trim();
        const update = () => (save.disabled = projectsBusy || !typed());
        field.addEventListener('input', () => {
          typedName = field.value;
          clearProjectError(form);
          update();
        });
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          if (typed()) createProject(typed());
          else field.focus();
        });
        update();
        const back = projectButton(secondary, 'Back', () => showProjects({ view: 'list' }));
        back.disabled = projectsBusy;
        actions.append(back, save);
        form.append(projectHeading('New project'), label, field, note, ...(projectsError ? [errorLine(projectsError)] : []), actions);
        return [form];
      }

      async function createProject(name) {
        if (projectsBusy) return;
        const turn = projectsTurn;
        projectsBusy = true;
        projectsSending = true;
        projectsError = '';
        drawProjects();
        let response = null;
        let saved = null;
        try {
          response = await fetch('/api/dashboard/projects', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name }),
            signal: AbortSignal.timeout(20000),
          });
          if (response.ok) saved = await response.json();
        } catch (error) {
          response = null;
        }
        projectsSending = false;
        if (saved) {
          grouping = { on: true, closed: grouping.closed.filter((key) => key !== saved.name.toLowerCase()) };
          groupProjects.checked = true;
          saveGrouping(grouping);
          await rowsStill(rows);
          if (latest) paint(withNewProject(latest, saved.name));
          refresh();
          if (turn === projectsTurn) await readProjects();
        }
        if (turn !== projectsTurn) return;
        projectsBusy = false;
        if (saved) return showProjects({ view: 'list' });
        if (response && response.status === 409) projectsError = 'This project already exists.';
        else if (response && response.status === 400) projectsError = 'A project cannot have this name.';
        else projectsError = 'Could not create the project. Try again.';
        drawProjects();
      }

      function projectField() {
        const field = document.createElement('input');
        field.id = 'projects-dialog-name';
        field.type = 'text';
        field.maxLength = ${PROJECT_NAME_LIMIT};
        field.autocomplete = 'off';
        field.value = typedName;
        field.dataset.part = 'name';
        field.setAttribute('aria-describedby', 'projects-dialog-note');
        return field;
      }

      function clearProjectError(form) {
        if (!projectsError) return;
        projectsError = '';
        const shown = form.querySelector('.dash-move-error');
        if (shown) shown.remove();
      }

      function removeView(project, plans) {
        const actions = text('div', 'dash-move-actions');
        const remove = projectButton(secondary + ' dash-remove', 'Remove', () => sendProject(project, null, false));
        remove.disabled = projectsBusy;
        const back = projectButton(secondary, 'Cancel', () => (projectsStart.view === 'remove' ? projectsDialog.close() : showProjects({ view: 'edit', project })));
        back.disabled = projectsBusy;
        actions.append(back, remove);
        return [
          projectHeading('Remove “' + project + '”?'),
          ...removeProjectText(plans).map((line) => text('p', 'dash-move-note', line)),
          ...(projectsError ? [errorLine(projectsError)] : []),
          actions,
        ];
      }

      function editView(project, plans) {
        const form = text('form', 'dash-edit-project');
        const label = text('label', '', 'Name');
        label.htmlFor = 'projects-dialog-name';
        const field = projectField();
        const note = text('p', 'dash-move-note');
        note.id = 'projects-dialog-note';
        note.setAttribute('aria-live', 'polite');
        const actions = text('div', 'dash-move-actions');
        const save = text('button', primary);
        save.type = 'submit';
        save.dataset.part = 'save';
        const typed = () => typedName.replace(/\\s+/g, ' ').trim();
        const other = () => {
          const key = typed().toLowerCase();
          const found = key === project.toLowerCase() ? null : ((projectList && projectList.projects) || []).find((entry) => entry.name.toLowerCase() === key);
          return found ? found.name : takenName && takenName.typed === typed() ? takenName.name : null;
        };
        const update = () => {
          const into = other();
          const said = renameProjectText(project, plans, into);
          if (note.textContent !== said) note.textContent = said;
          save.textContent = into ? 'Merge' : 'Rename';
          save.disabled = projectsBusy || !typed() || typed() === project;
        };
        field.addEventListener('input', () => {
          typedName = field.value;
          clearProjectError(form);
          update();
        });
        form.addEventListener('submit', (event) => {
          event.preventDefault();
          if (typed() && typed() !== project) sendProject(project, typed(), Boolean(other()));
          else field.focus();
        });
        update();
        const remove = projectButton('dash-remove-link', 'Remove', () => showProjects({ view: 'remove', project }));
        const back = projectButton(secondary, projectsStart.view === 'list' ? 'Back' : 'Cancel', leaveProject);
        remove.disabled = projectsBusy;
        back.disabled = projectsBusy;
        actions.append(remove, back, save);
        form.append(
          projectHeading('Edit project'),
          text('p', 'dash-move-plan', plans === null ? project : project + ', ' + plansText(plans)),
          label,
          field,
          note,
          ...(projectsError ? [errorLine(projectsError)] : []),
          actions,
        );
        return [form];
      }

      // Draws the view again, and keeps the focus and the caret where they were.
      function drawProjects() {
        const { view, project } = projectsAt;
        const key = (project || '').toLowerCase();
        const entry = projectList && projectList.projects.find((found) => found.name.toLowerCase() === key);
        const plans = entry ? entry.plans : null;
        const held = projectsDialog.contains(document.activeElement) ? document.activeElement : null;
        const part = held && held.dataset.part;
        const caret = part === 'name' ? [held.selectionStart, held.selectionEnd] : null;
        projectsDialog.replaceChildren(...(view === 'list' ? projectListView() : view === 'new' ? newView() : view === 'remove' ? removeView(project, plans) : editView(project, plans)));
        if (!held) return;
        const next = (part && projectsDialog.querySelector('[data-part="' + CSS.escape(part) + '"]:not(:disabled)')) || projectsDialog.querySelector('h2');
        next.focus({ preventScroll: true });
        if (caret && next.dataset.part === 'name') next.setSelectionRange(caret[0], caret[1]);
      }

      document.getElementById('manage-projects').addEventListener('click', () => {
        document.getElementById('dash-options').hidePopover();
        openProjects({ view: 'list' });
      });
      // It stays open during a request, so a failure has a place to show.
      closeOnPressOutside(projectsDialog, () => !projectsSending);
      projectsDialog.addEventListener('cancel', (event) => {
        if (projectsSending) event.preventDefault();
      });
      projectsDialog.addEventListener('close', () => {
        projectsTurn += 1;
        const head = managedProject && groupMenuButton(managedProject);
        (head || optionsButton).focus({ preventScroll: true });
      });
      bottomSheet(projectsDialog, () => !projectsSending);

      function motionOff() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      }

      // A period switch keeps the last rows on screen, dimmed, until the new ones are painted.
      function setPending(on) {
        for (const node of [stats, list]) {
          node.classList.toggle('dash-pending', on);
          if (on) node.setAttribute('aria-busy', 'true');
          else node.removeAttribute('aria-busy');
        }
      }

      function setRefreshing(on) {
        refreshButton.disabled = on;
        refreshButton.setAttribute('aria-label', on ? 'Refreshing' : 'Refresh');
        if (on) refreshButton.setAttribute('aria-busy', 'true');
        else refreshButton.removeAttribute('aria-busy');
      }

      // A message in place of the rows, or nothing to show them again.
      function showEmpty(nodes) {
        empty.replaceChildren(...nodes);
        empty.hidden = nodes.length === 0;
        listHead.hidden = nodes.length > 0;
        rows.hidden = nodes.length > 0;
      }

      function showLoadError() {
        const retry = text('button', 'plan-btn plan-btn-secondary', 'Try again');
        retry.type = 'button';
        retry.addEventListener('click', () => {
          rows.innerHTML = rowSkeleton;
          showEmpty([]);
          listHead.hidden = true;
          list.setAttribute('aria-busy', 'true');
          status.textContent = 'Loading plans…';
          refresh('first');
        });
        showEmpty([text('p', '', 'Could not read the dashboard.'), retry]);
      }

      // reveal: the first rows rise in, staggered. fade: the new rows fade in place, all at once,
      // while the tabs and the column headings stay where they are.
      function drawRows(payload, reveal, fade) {
        const plans = Array.isArray(payload.plans) ? payload.plans : [];
        const now = Date.now();
        const reader = { activity: planActivity, asking: openQuestions, usedAt: (plan) => lastUsedAt(plan, now) };
        for (const button of tabButtons) {
          button.querySelector('span').textContent = String(listPlans(plans, button.dataset.filter, reader).length);
        }
        const matching = listPlans(plans, filter, reader);
        matchingCount = matching.length;
        drawSelection();
        // Projects the person made have a section also without a plan in the period.
        const unused = (payload.projects || []).filter((project) => project.created).map((project) => project.name);
        // Without a project on any plan there is nothing to group.
        const grouped = grouping.on && (unused.length > 0 || plans.some((plan) => plan.project));
        // An empty project has nothing to wait on, work on, or finish, so only All shows it.
        const groups = grouped ? groupPlans(matching, reader, filter === 'all' ? unused : []) : [];
        const limit = grouped || showAll ? matching.length : Math.max(rowsShown, listPlans(matching, 'waiting', reader).length);
        const hidden = Math.max(0, matching.length - limit);
        more.hidden = hidden === 0;
        more.textContent = 'Show ' + hidden + ' more';
        if (matching.length === 0 && groups.length === 0) {
          const lines = [text('p', '', emptyPlansText(filter, period))];
          if (plans.length === 0) lines.push(text('p', '', ${JSON.stringify(EMPTY_PLANS_HINT)}));
          showEmpty(lines);
          rows.replaceChildren();
          followProjectMenu();
          return;
        }
        showEmpty([]);
        listHead.hidden = grouped;
        if (grouped) rows.dataset.grouped = '';
        else delete rows.dataset.grouped;
        const next = grouped ? groups.flatMap(groupItems) : matching.slice(0, limit).map(renderRow);
        setRows(next, reveal || fade);
        // Added last, so the next poll does not take the class for a change and draw every row again.
        next.forEach((row, index) => {
          if (reveal || fade) row.classList.add('enter');
          if (reveal) row.style.animationDelay = Math.min(index, 8) * 30 + 'ms';
        });
      }

      function groupItems(group) {
        const open = !grouping.closed.includes(group.key);
        const head = renderGroup(group, open);
        if (!open) return [head];
        if (group.plans.length === 0) return [head, renderGroupEmpty(group)];
        // Rows with a question come first in a section, so the count of them is a safe limit.
        const limit = fullGroups.has(group.key) ? group.plans.length : Math.max(groupRowsShown, group.waiting);
        const hidden = Math.max(0, group.plans.length - limit);
        return [head, ...group.plans.slice(0, limit).map(renderRow), ...(hidden > 0 ? [renderGroupMore(group, hidden)] : [])];
      }

      // Nothing slides and nothing fades out first: the new rows replace the old ones in the same
      // frame and fade in there. A new period also brightens the numbers and the list from their
      // dimmed state as .dash-pending comes off (the transition is on the view itself).
      function paint(payload) {
        const kind = motion;
        motion = 'quiet';
        const still = motionOff();
        latest = payload;
        painted = true;
        if (awaitingPaint) {
          awaitingPaint = false;
          setPending(false);
        }
        const summary = payload.summary || {};
        drawSelection();
        stats.replaceChildren(factList(summaryFacts(summary, formatDuration(summary.durationMs), true)));
        // Same text as dashboardStatusLine in src/dashboardFormat.ts.
        const range = summary.from ? rangeText(summary.from, summary.to) : '';
        status.textContent = (summary.label || 'Period') + (range ? ' · ' + range : '');
        notice.hidden = true;
        drawRows(payload, kind === 'enter' && !still, (kind === 'filter' || kind === 'period') && !still);
      }

      // Selecting plans, to move them together. The rows show a check in place of the ring.
      const selectionBar = document.getElementById('selection');
      const selectionCount = document.getElementById('selection-count');
      // Plans the tab shows, also those in collapsed sections.
      let matchingCount = 0;
      const selectButton = document.getElementById('select-plans');
      const selectionMove = document.getElementById('selection-move');

      // Selected plans that are still there.
      function selectedPlans() {
        return selection && latest ? selection.filter((id) => latest.plans.some((plan) => plan.id === id)) : [];
      }

      function drawSelection() {
        const count = selectedPlans().length;
        selectionBar.hidden = !selection || list.hidden;
        if (selection) list.dataset.selecting = '';
        else delete list.dataset.selecting;
        const said = count + ' selected';
        if (selectionCount.textContent !== said) selectionCount.textContent = said;
        selectionMove.disabled = count === 0;
        selectButton.disabled = Boolean(selection) || list.hidden || matchingCount === 0;
      }

      async function startSelection() {
        openPlan = null;
        selection = [];
        drawSelection();
        await rowsStill(rows);
        if (latest) drawRows(latest);
        // The options menu is gone when a selection starts from it, so the keyboard goes on at the first check.
        const first = rows.querySelector('.dash-check input');
        if (first && !list.contains(document.activeElement)) first.focus({ preventScroll: true });
      }

      function toggleSelected(id) {
        selection = selection.includes(id) ? selection.filter((other) => other !== id) : [...selection, id];
        drawSelection();
        const row = rows.querySelector('[data-plan="' + CSS.escape(id) + '"]');
        if (row) {
          // In place, so the check keeps the focus.
          const on = selection.includes(id);
          if (on) row.dataset.selected = '';
          else delete row.dataset.selected;
          // The browser puts back the check of a click on it when the click is over.
          setTimeout(() => {
            const box = row.querySelector('.dash-check input');
            if (box) box.checked = Boolean(selection && selection.includes(id));
          });
          drawn.set(row, row.outerHTML);
        }
      }

      async function endSelection() {
        if (!selection) return;
        selection = null;
        drawSelection();
        await rowsStill(rows);
        if (latest) drawRows(latest);
      }

      selectButton.addEventListener('click', () => {
        document.getElementById('dash-options').hidePopover();
        startSelection();
      });
      function cancelSelection() {
        endSelection();
        optionsButton.focus({ preventScroll: true });
      }
      document.getElementById('selection-cancel').addEventListener('click', cancelSelection);
      selectionMove.addEventListener('click', () => askMove(selectedPlans()));
      document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !selection || event.defaultPrevented || document.querySelector('dialog[open], :popover-open')) return;
        if (event.target instanceof Element && event.target.closest('.dash-search input')) return;
        cancelSelection();
      });

      const toastLine = document.getElementById('toast');
      let toastTimer = 0;
      function toast(said) {
        clearTimeout(toastTimer);
        toastLine.textContent = said;
        toastTimer = setTimeout(() => (toastLine.textContent = ''), 5000);
      }

      const plansOf = (ids) => ((latest && latest.plans) || []).filter((plan) => ids.includes(plan.id));
      function nameOf(ids) {
        const plan = plansOf(ids)[0];
        return ids.length === 1 ? (plan && plan.title) || 'Untitled plan' : plansText(ids.length);
      }

      dragPlans(list, {
        enabled: () => painted && !document.querySelector('dialog[open]'),
        plansWith: (id) => (selectedPlans().includes(id) ? selectedPlans() : [id]),
        home: (ids) => sharedProject(plansOf(ids)),
        onDrop: async (ids, project) => {
          if (!(await movePlans(ids, project))) toast(ids.length === 1 ? 'Could not move the plan. Try again.' : 'Could not move the plans. Try again.');
        },
      });

      function followInternalPage(event) {
        if (motionOff()) return;
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const target = event.target;
        const link = target && target.closest ? target.closest('a[href]') : null;
        if (!link || link.target === '_blank' || link.hasAttribute('download')) return;
        let url;
        try {
          url = new URL(link.href, window.location.href);
        } catch (error) {
          return;
        }
        if (url.origin !== window.location.origin) return;
        if (url.pathname !== '/' && url.pathname !== '/dashboard') return;
        if (url.pathname === window.location.pathname) return;
        event.preventDefault();
        const main = document.querySelector('main');
        const leaving = main.animate(
          [
            { opacity: 1, transform: 'translateY(0px)' },
            { opacity: 0, transform: 'translateY(8px)' },
          ],
          { duration: 200, easing: 'cubic-bezier(0.23, 1, 0.32, 1)', fill: 'forwards' },
        );
        leaving.finished.then(() => {
          window.location.assign(url.href);
        });
      }

      // A dot on the options button while something only its popover shows is chosen.
      function markOptions() {
        const marked = !tabFilters.includes(filter) || searchVersions.checked || searchAny.checked;
        if (marked) optionsButton.dataset.on = '';
        else delete optionsButton.dataset.on;
      }

      function syncPressed() {
        for (const button of periodButtons) {
          button.setAttribute('aria-pressed', button.getAttribute('data-period') === period ? 'true' : 'false');
        }
        for (const button of tabButtons) {
          button.setAttribute('aria-pressed', button.dataset.filter === filter ? 'true' : 'false');
        }
        for (const choice of statusChoices) choice.checked = choice.value === filter;
        markOptions();
      }

      // kind: 'first' (skeleton on screen), 'period' (dim the last rows), 'manual' (the Refresh
      // button spins), or nothing for a poll, which changes nothing on screen until it answers.
      async function refresh(kind) {
        syncPressed();
        const mine = ++refreshToken;
        if (kind === 'period' && painted) {
          setPending(true);
          status.textContent = 'Loading ' + (periodPhrase[period] || 'this period') + '…';
        }
        if (kind === 'manual') setRefreshing(true);
        try {
          const response = await fetch(apiPath + '?period=' + encodeURIComponent(period), { cache: 'no-store' });
          if (!response.ok) throw new Error('Request failed');
          const payload = await response.json();
          await rowsStill(rows);
          // A newer read is on the way. It paints instead.
          if (mine !== refreshToken) return;
          awaitingPaint = true;
          if (!painted) list.removeAttribute('aria-busy');
          paint(payload);
        } catch (error) {
          if (mine !== refreshToken) return;
          setPending(false);
          status.textContent = 'Could not read the dashboard.';
          if (painted) notice.hidden = false;
          else showLoadError();
        } finally {
          if (kind === 'manual') setRefreshing(false);
        }
      }

      for (const button of periodButtons) {
        button.addEventListener('click', () => {
          const nextPeriod = button.getAttribute('data-period') || 'day';
          if (nextPeriod === period) return;
          period = nextPeriod;
          motion = 'period';
          const next = new URL(window.location.href);
          next.searchParams.set('period', period);
          history.replaceState(null, '', next);
          refresh('period');
        });
      }
      function chooseFilter(next) {
        if (next === filter) return;
        filter = next;
        showAll = false;
        fullGroups = new Set();
        motion = 'filter';
        syncPressed();
        if (latest) paint(latest);
      }
      for (const button of tabButtons) button.addEventListener('click', () => chooseFilter(button.dataset.filter));
      for (const choice of statusChoices) choice.addEventListener('change', () => chooseFilter(choice.value));
      groupProjects.addEventListener('change', async () => {
        await rowsStill(rows);
        grouping = { ...grouping, on: groupProjects.checked };
        saveGrouping(grouping);
        motion = 'filter';
        if (latest) paint(latest);
      });
      more.addEventListener('click', async () => {
        await rowsStill(rows);
        showAll = true;
        const from = rows.children.length;
        if (latest) drawRows(latest);
        // The button is gone. Continue from the first row it added.
        const next = rows.children[from];
        if (next) next.querySelector('.dash-row-head a, .dash-row-head button').focus({ preventScroll: true });
      });
      keepDismissOffRows();
      (${hideBarsOnScroll.toString()})();
      for (const button of document.querySelectorAll('[popovertarget]')) {
        const popover = document.getElementById(button.getAttribute('popovertarget'));
        popover.addEventListener('beforetoggle', (event) => {
          if (event.newState === 'open') placePopover(button, popover, Boolean(button.closest('.titlebar')));
        });
      }
      refreshButton.addEventListener('click', () => {
        if (refreshButton.disabled) return;
        motion = 'filter';
        refresh('manual');
      });
      document.addEventListener('click', followInternalPage);

      // Search across the listed plans by title and text, with fuzzy matching. The service runs
      // the search. The field searches while someone types, at most once per SEARCH_THROTTLE_MS,
      // and Enter searches at once. Live text only unless "Include saved versions" is checked.
      const highlightParts = (${highlightParts.toString()});
      const hitHref = (${hitHref.toString()});
      const hitWhere = (${hitWhere.toString()});
      const planOpenUrl = (${planOpenUrl.toString()});
      const searchSummary = (${searchSummary.toString()});
      const versionLabel = (${versionLabel.toString()});
      const throttle = (${throttle.toString()});
      const searchMinTyped = ${JSON.stringify(SEARCH_MIN_TYPED)};
      const searchThrottleMs = ${JSON.stringify(SEARCH_THROTTLE_MS)};
      const searchSkeleton = ${JSON.stringify(searchSkeletonHtml())};
      const searchForm = document.getElementById('search-form');
      const searchBox = document.getElementById('search-box');
      const searchQuery = document.getElementById('search-query');
      const searchVersions = document.getElementById('search-versions');
      const searchAny = document.getElementById('search-any');
      const searchActions = document.getElementById('search-actions');
      const searchClear = document.getElementById('search-clear');
      const searchRetry = document.getElementById('search-retry');
      const searchView = document.getElementById('search-view');
      const searchStatus = document.getElementById('search-status');
      const searchResults = document.getElementById('search-results');
      let searchToken = 0;
      let searchAbort = null;
      // The results on screen. A new search keeps them, dimmed, until its own arrive.
      let shownResult = null;
      const typedSearch = throttle((value) => {
        runSearch(value);
      }, searchThrottleMs);

      function stopSearch() {
        typedSearch.cancel();
        searchToken += 1;
        if (searchAbort) searchAbort.abort();
        searchAbort = null;
        delete searchBox.dataset.busy;
        searchResults.removeAttribute('aria-busy');
      }

      function showList() {
        stopSearch();
        searchView.hidden = true;
        searchActions.hidden = true;
        searchRetry.hidden = true;
        list.hidden = false;
        drawSelection();
        searchResults.replaceChildren();
        shownResult = null;
      }

      function markedNode(tag, className, value, terms, ranges) {
        const node = text(tag, className);
        for (const part of highlightParts(value, terms, ranges)) {
          node.append(part.match ? text('mark', '', part.text) : part.text);
        }
        return node;
      }

      function relativeUrl(value) {
        if (!value) return '';
        try {
          const url = new URL(value, window.location.href);
          return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : '';
        } catch (error) {
          return '';
        }
      }

      function renderSearch(result) {
        shownResult = result;
        searchStatus.textContent = searchSummary(result);
        searchResults.replaceChildren();
        for (const plan of result.plans) {
          const card = text('article', 'dash-search-plan');
          const heading = document.createElement('h3');
          const title = plan.title || 'Untitled plan';
          const matched = Array.isArray(plan.titleMatched) ? plan.titleMatched : [];
          const label = matched.length > 0 ? markedNode('span', '', title, matched, plan.titleRanges) : document.createTextNode(title);
          const planUrl = relativeUrl(planOpenUrl(plan));
          if (planUrl) {
            const link = document.createElement('a');
            link.href = planUrl;
            link.append(label);
            heading.append(link);
          } else {
            heading.append(label);
          }
          card.append(heading);
          const projectMatched = Array.isArray(plan.projectMatched) ? plan.projectMatched : [];
          if (plan.project) card.append(markedNode('span', 'dash-search-project', plan.project, projectMatched));
          if (plan.versions.length === 0 && matched.length > 0) card.append(text('span', 'dash-search-title-match', 'Title match'));
          for (const version of plan.versions) {
            const block = text('section', 'dash-search-version');
            block.append(text('span', version.live ? 'dash-search-version-label' : 'dash-search-version-label saved', versionLabel(version)));
            const list = text('ul', 'dash-search-hits');
            for (const hit of version.hits) {
              const item = document.createElement('li');
              const href = relativeUrl(hitHref(version, hit));
              const row = href ? document.createElement('a') : document.createElement('div');
              row.className = 'dash-search-hit';
              if (href) row.href = href;
              row.append(text('span', 'dash-search-where', hitWhere(hit)), markedNode('span', 'dash-search-snippet', hit.snippet, result.terms, hit.ranges));
              item.append(row);
              list.append(item);
            }
            block.append(list);
            card.append(block);
          }
          searchResults.append(card);
        }
      }

      function searchFailed(message) {
        shownResult = null;
        searchResults.replaceChildren();
        searchStatus.textContent = message;
        searchRetry.hidden = false;
      }

      async function runSearch(value) {
        const query = (typeof value === 'string' ? value : searchQuery.value).trim();
        if (!query) {
          showList();
          return;
        }
        stopSearch();
        const token = searchToken;
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        searchAbort = controller;
        const params = new URLSearchParams({ q: query, fuzzy: 'on' });
        if (searchVersions.checked) params.set('version', 'all');
        if (searchAny.checked) params.set('match', 'any');
        list.hidden = true;
        drawSelection();
        searchView.hidden = false;
        searchActions.hidden = false;
        searchRetry.hidden = true;
        searchBox.dataset.busy = '';
        searchStatus.textContent = 'Searching…';
        if (shownResult) searchResults.setAttribute('aria-busy', 'true');
        else searchResults.innerHTML = searchSkeleton;
        try {
          const response = await fetch(apiPath + '/search?' + params.toString(), {
            cache: 'no-store',
            signal: controller ? controller.signal : undefined,
          });
          const body = await response.json().catch(() => null);
          if (token !== searchToken) return;
          delete searchBox.dataset.busy;
          searchResults.removeAttribute('aria-busy');
          searchAbort = null;
          if (!response.ok) {
            searchFailed((body && body.error) || 'Could not search the plans.');
            return;
          }
          renderSearch(body);
        } catch (error) {
          if (token !== searchToken) return;
          delete searchBox.dataset.busy;
          searchResults.removeAttribute('aria-busy');
          searchAbort = null;
          searchFailed('Could not search the plans.');
        }
      }

      searchForm.addEventListener('submit', (event) => {
        event.preventDefault();
        typedSearch.cancel();
        runSearch();
      });
      searchQuery.addEventListener('input', () => {
        const value = searchQuery.value.trim();
        if (!value) {
          if (!searchView.hidden) showList();
          else typedSearch.cancel();
          return;
        }
        if (value.length < searchMinTyped) {
          typedSearch.cancel();
          return;
        }
        typedSearch(searchQuery.value);
      });
      // A changed option reruns a search that is already shown.
      for (const option of [searchVersions, searchAny]) {
        option.addEventListener('change', () => {
          markOptions();
          if (!searchView.hidden) {
            typedSearch.cancel();
            runSearch();
          }
        });
      }
      searchRetry.addEventListener('click', () => runSearch());
      searchClear.addEventListener('click', () => {
        searchQuery.value = '';
        showList();
        searchQuery.focus();
      });
      searchQuery.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && (!searchView.hidden || searchQuery.value)) {
          event.stopPropagation();
          searchQuery.value = '';
          showList();
        }
      });
      searchQuery.addEventListener('search', () => {
        if (!searchQuery.value.trim()) showList();
      });
      // Poll only while this tab is on screen. A hidden tab sends no dashboard requests.
      function startPolling() {
        if (window.__livingPlanDashboardTimer) clearInterval(window.__livingPlanDashboardTimer);
        window.__livingPlanDashboardTimer = null;
        if (document.visibilityState === 'hidden') return;
        window.__livingPlanDashboardTimer = setInterval(refresh, 4000);
      }
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'hidden') refresh();
        startPolling();
      });
      refresh('first');
      startPolling();
    })();`
}
