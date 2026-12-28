import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, isRedirect, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { DASHBOARD_IDLE_MS, dashboardActive, dashboardPollInterval, refreshOnReturn } from "../dashboardPoll";
import { lastUsedAt, openQuestions, planActivity, type DashboardPeriod, type DashboardRow, type DashboardSummary } from "../dashboard.ts";
import {
  DASHBOARD_FILTERS,
  DASHBOARD_TABS,
  dashboardStatusLine,
  durationPhrase,
  EMPTY_PLANS_HINT,
  emptyPlansText,
  formatDuration,
  formatWhen,
  groupPlans,
  listPlans,
  outcomeLabel,
  phasesText,
  planReader,
  planSummary,
  plansText,
  projectNames,
  questionsText,
  readGrouping,
  ringFraction,
  safeHttpUrl,
  saveGrouping,
  statusLabel,
  summaryFacts,
  usedAgo,
  type DashboardFilter,
  type Fact,
  type GroupingChoice,
  type PlanGroup,
} from "../dashboardFormat.ts";
import { agentSeenAgo } from "../agentPresence.ts";
import { dashboardRowsCss, GROUP_ROWS_SHOWN, keepDismissOffRows, phaseBar, progressRing, rowClicks, ROWS_SHOWN, rowsStill } from "../dashboardRows.ts";
import { Button } from "../../client/ui/button.tsx";
import { HostBar } from "../HostBar.tsx";
import { loadAccount, type AccountPayload } from "../planFns.ts";
import { PlanRowActions } from "./PlanRowActions.tsx";
import { ManageProjects, type ProjectsView } from "./ManageProjects.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../../client/ui/dropdown-menu.tsx";
import { MoveToProject } from "./MoveToProject.tsx";
import { DashboardPopover } from "./DashboardPopover.tsx";
import { DashboardSearch } from "./DashboardSearch.tsx";
import { dashboardLoadingCss, ROW_SKELETON_WIDTHS } from "../dashboardLoading.ts";
import { startOfflineEngine } from "../../client/offline/engine.ts";
import { refreshDeviceDashboards } from "../../client/offline/warmPlans.ts";
import { dashboardAccountDecision, isAccountNetworkFailure } from "../offlineSync.ts";
import "./dashboard.css";
import { ChartNoAxesColumn, ChevronDown, Ellipsis, Folder, RefreshCcw } from "lucide-react";

const LEDE =
  "Hosted plans for this account. Summaries follow the local day, week, and month. Each published version is stored on this host, and the latest 10 are kept. Loopback plans stay on your machine.";

const PERIODS: Array<{ id: DashboardPeriod; label: string; aria?: string }> = [
  { id: "day", label: "Today" },
  { id: "week", label: "Week", aria: "This week" },
  { id: "month", label: "Month", aria: "This month" },
];

const PERIOD_PHRASE: Record<DashboardPeriod, string> = { day: "today", week: "this week", month: "this month" };

type DashboardSearch = { period?: DashboardPeriod };

type DashboardPlan = DashboardRow & { historyUrl?: string };

type DashboardBody = {
  summary: DashboardSummary;
  plans: DashboardPlan[];
};

/** enter: the first rows rise in. swap: the rows fade in place. quiet: polls repaint without motion. */
type Shift = "enter" | "swap" | "quiet";


type DashboardResult = { body: DashboardBody; savedAt: number; offline: boolean };

function dashboardKey(period: DashboardPeriod) {
  return ["account-dashboard", period] as const;
}

/** Network first, then this device's copy. Throws only when neither is there. */
async function readDashboard(period: DashboardPeriod): Promise<DashboardResult> {
  const engine = await startOfflineEngine();
  const result = await refreshDeviceDashboards(engine, { period, force: true });
  if ("missing" in result) throw new Error("Could not read the dashboard.");
  return { body: result.body as DashboardBody, savedAt: result.savedAt, offline: result.offline };
}

export const Route = createFileRoute("/dashboard")({
  validateSearch: (search: Record<string, unknown>): DashboardSearch => {
    const period = search.period;
    if (period === "day" || period === "week" || period === "month") return { period };
    return {};
  },
  loader: async () => {
    const browser = typeof window !== "undefined";
    const online = browser ? navigator.onLine : true;
    try {
      const result = await loadAccount();
      if (
        !result.ok ||
        dashboardAccountDecision({ ok: result.ok, networkFailure: false, hasStored: false }) ===
          "login"
      ) {
        throw redirect({ to: "/login", search: { next: "/dashboard" } });
      }
      if (browser) {
        const engine = await startOfflineEngine();
        engine?.rememberAccount(result.account);
      }
      return result.account;
    } catch (error) {
      if (isRedirect(error) || !browser || !isAccountNetworkFailure(error, online)) throw error;
      const engine = await startOfflineEngine();
      const stored = engine?.account()?.payload;
      if (!isAccountPayload(stored)) throw error;
      return stored;
    }
  },
  // Opening settings only changes the search. Keep the loaded page.
  shouldReload: ({ cause }) => cause !== 'stay',
  component: DashboardPage,
});

function DashboardPage() {
  const account = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const period = search.period ?? "day";
  const [filter, setFilter] = useState<DashboardFilter>("all");
  const [searching, setSearching] = useState(false);
  /** The one open row. */
  const [openPlan, setOpenPlan] = useState<string | null>(null);
  /** True while a row grows or shrinks. */
  const [moving, setMoving] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const [rowClick] = useState(rowClicks);
  const [showAll, setShowAll] = useState(false);
  /** Project sections: on or off, and the collapsed ones. Saved on this device, which the server cannot read. */
  const [grouping, setGrouping] = useState<GroupingChoice>({ on: true, closed: [] });
  useLayoutEffect(() => setGrouping(readGrouping()), []);
  /** The sections "Show more" was pressed in. */
  const [fullGroups, setFullGroups] = useState<string[]>([]);
  /** The row above a pressed "Show more". The button is gone then, so focus continues after this row. */
  const lastShown = useRef<Element | null>(null);
  useLayoutEffect(() => {
    lastShown.current?.nextElementSibling?.querySelector<HTMLElement>(".dash-row-head a, .dash-row-head button")?.focus({ preventScroll: true });
    lastShown.current = null;
  }, [fullGroups]);
  const [movingPlan, setMovingPlan] = useState<DashboardPlan | null>(null);
  const [managing, setManaging] = useState<ProjectsView | null>(null);
  /** The project whose menu gets the focus when the dialog closes. Empty is the options button. */
  const managedProject = useRef("");
  const [shift, setShift] = useState<Shift>("enter");
  const [refreshing, setRefreshing] = useState(false);
  // The server cannot know this, and React does not correct a `disabled` it rendered, so both start the same.
  const [online, setOnline] = useState(true);
  const queryClient = useQueryClient();

  // Refreshes once a minute, and only while this window has focus, was used in the last few
  // minutes and is online: each refresh reads D1, which bills every row. Coming back refreshes once
  // when the rows are a minute old. Nothing reads in the background. A failed refresh keeps the last rows.
  const [active, setActive] = useState(() =>
    typeof document === "undefined" ? true : document.hasFocus(),
  );
  const dashboard = useQuery({
    queryKey: dashboardKey(period),
    queryFn: () => readDashboard(period),
    refetchInterval: () => dashboardPollInterval({ online: navigator.onLine, active }),
    // The activity listener below refreshes when someone comes back. A tab switch or a reconnect
    // in an unattended window reads nothing.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // The query reads this device's copy itself when the network is down.
    networkMode: "always",
    // A new period keeps the last numbers on screen, dimmed, until its own arrive.
    placeholderData: keepPreviousData,
  });

  useEffect(keepDismissOffRows, []);

  useEffect(() => {
    let cancelled = false;
    /** Show this device's saved copy right away, before the network answers. */
    void startOfflineEngine().then((engine) => {
      const saved = engine?.dashboard(period);
      if (cancelled || !saved || queryClient.getQueryData(dashboardKey(period))) return;
      // updatedAt 0 keeps it stale, so the network read in flight still replaces it.
      queryClient.setQueryData<DashboardResult>(
        dashboardKey(period),
        {
          body: saved.payload as DashboardBody,
          savedAt: saved.savedAt,
          offline: !navigator.onLine,
        },
        { updatedAt: 0 },
      );
    });
    return () => {
      cancelled = true;
    };
  }, [period, queryClient]);

  // Read in the handlers without re-adding the listeners on every refresh.
  const activity = useRef({ active, lastActivityAt: Date.now(), dataUpdatedAt: 0 });
  activity.current.active = active;
  activity.current.dataUpdatedAt = dashboard.dataUpdatedAt;
  useEffect(() => {
    function used() {
      if (!document.hasFocus()) return;
      const now = Date.now();
      activity.current.lastActivityAt = now;
      if (activity.current.active) return;
      setActive(true);
      if (navigator.onLine && refreshOnReturn(activity.current.dataUpdatedAt, now)) {
        void queryClient.refetchQueries({ queryKey: ["account-dashboard"], type: "active" });
      }
    }
    function away() {
      setActive(false);
    }
    function checkIdle() {
      const now = Date.now();
      if (!dashboardActive({ focused: document.hasFocus(), lastActivityAt: activity.current.lastActivityAt, now })) away();
    }
    const events = ["focus", "pointerdown", "pointermove", "keydown", "wheel"] as const;
    for (const name of events) window.addEventListener(name, used, { passive: true });
    window.addEventListener("blur", away);
    const idleTimer = window.setInterval(checkIdle, DASHBOARD_IDLE_MS / 5);
    return () => {
      for (const name of events) window.removeEventListener(name, used);
      window.removeEventListener("blur", away);
      window.clearInterval(idleTimer);
    };
  }, [queryClient]);

  useEffect(() => {
    function onOnline() {
      setOnline(true);
    }
    function onOffline() {
      setOnline(false);
      // Switch to this device's copy and its "Offline" line right away.
      void queryClient.refetchQueries({ queryKey: ["account-dashboard"] });
    }
    setOnline(navigator.onLine);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [queryClient]);

  function toggleRow(id: string) {
    setMoving(true);
    setOpenPlan((current) => (current === id ? null : id));
  }

  useEffect(() => {
    if (!moving) return;
    let cancelled = false;
    void (listRef.current ? rowsStill(listRef.current) : Promise.resolve()).then(() => {
      if (!cancelled) setMoving(false);
    });
    return () => {
      cancelled = true;
    };
  }, [moving]);

  // New rows wait until then (see rowsStill).
  const latest = dashboard.data?.body ?? null;
  const still = useRef(latest);
  if (!moving) still.current = latest;
  const payload = moving ? still.current : latest;
  const error = dashboard.isError ? "Could not read the dashboard." : "";
  const offlineAt = !dashboard.isError && dashboard.data?.offline ? dashboard.data.savedAt : null;
  // The rows on screen belong to the period before this one. Its own are on the way.
  const switching = dashboard.isPlaceholderData && !dashboard.isError;

  // The shift plays when the new rows arrive, not while the old ones wait. Each filter starts the
  // window again, so a quick run of filters fades every set.
  useEffect(() => {
    if (!payload || shift === "quiet" || switching) return;
    const timer = window.setTimeout(() => setShift("quiet"), 240);
    return () => window.clearTimeout(timer);
  }, [payload, shift, switching, filter]);

  // Refresh fades the rows in the commit that brings them, before paint, rather than whenever the
  // await resumes, which React may render apart from the new rows. A moving row holds them back.
  const swapOnRead = useRef(false);
  const shownRead = useRef(dashboard.dataUpdatedAt);
  useLayoutEffect(() => {
    if (moving || shownRead.current === dashboard.dataUpdatedAt) return;
    shownRead.current = dashboard.dataUpdatedAt;
    if (!swapOnRead.current) return;
    swapOnRead.current = false;
    setShift("swap");
  }, [dashboard.dataUpdatedAt, moving]);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    swapOnRead.current = true;
    try {
      const result = await dashboard.refetch();
      if (!result.isSuccess) swapOnRead.current = false;
    } finally {
      setRefreshing(false);
    }
  }

  // The period whose rows are on screen. The list swaps in the commit where the new period's rows
  // show, from the cache at once or after the dimmed wait, so the click itself never animates the
  // old rows, however late the router commits the new search.
  const shownPeriod = useRef(period);
  useLayoutEffect(() => {
    if (switching || shownPeriod.current === period) return;
    shownPeriod.current = period;
    setShift("swap");
  }, [period, switching]);

  function choosePeriod(next: DashboardPeriod) {
    if (next === period) return;
    void navigate({ to: "/dashboard", search: { period: next }, replace: true });
  }

  function chooseFilter(next: DashboardFilter) {
    if (next === filter) return;
    setShift("swap");
    setShowAll(false);
    setFullGroups([]);
    setFilter(next);
  }

  function chooseGrouping(next: GroupingChoice) {
    setGrouping(next);
    saveGrouping(next);
  }

  function toggleGroup(key: string) {
    const closed = grouping.closed.includes(key) ? grouping.closed.filter((other) => other !== key) : [...grouping.closed, key];
    chooseGrouping({ ...grouping, closed });
  }

  function manageProjects(view: ProjectsView) {
    managedProject.current = view.view === "list" ? "" : view.project;
    document.getElementById("dash-options")?.hidePopover();
    setManaging(view);
  }

  /** Show a rename, a merge, or a removal at once. The next read confirms it. */
  async function projectChanged(project: string, name: string | null) {
    const from = project.toLowerCase();
    const to = (name ?? "").toLowerCase();
    if (managedProject.current) managedProject.current = name ?? "";
    // Show where the plans went, also when that section was collapsed.
    chooseGrouping({ ...grouping, closed: grouping.closed.filter((key) => key !== from && key !== to) });
    await queryClient.cancelQueries({ queryKey: ["account-dashboard"] });
    queryClient.setQueriesData<DashboardResult>({ queryKey: ["account-dashboard"] }, (current) =>
      current
        ? {
            ...current,
            body: {
              ...current.body,
              plans: current.body.plans.map((row) => (row.project?.toLowerCase() === from ? { ...row, project: name } : row)),
            },
          }
        : current,
    );
    void queryClient.invalidateQueries({ queryKey: ["account-dashboard"] });
  }

  /** Move a plan to a project, or to none when it is empty. False when the request failed. */
  async function moveToProject(plan: DashboardPlan, name: string): Promise<boolean> {
    const response = await fetch(`/api/account/plans/${encodeURIComponent(plan.id)}/project`, {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project: name || null }),
    }).catch(() => null);
    if (!response?.ok) return false;
    const { project } = (await response.json()) as { project: string | null };
    // Show where it went, also when that section was collapsed or cut short.
    const key = (project ?? "").toLowerCase();
    chooseGrouping({ ...grouping, closed: grouping.closed.filter((other) => other !== key) });
    setFullGroups((full) => [...full, key]);
    // A read that began before the move would bring the old project back.
    await queryClient.cancelQueries({ queryKey: ["account-dashboard"] });
    queryClient.setQueriesData<DashboardResult>({ queryKey: ["account-dashboard"] }, (current) =>
      current
        ? { ...current, body: { ...current.body, plans: current.body.plans.map((row) => (row.id === plan.id ? { ...row, project } : row)) } }
        : current,
    );
    void queryClient.invalidateQueries({ queryKey: ["account-dashboard"] });
    return true;
  }

  /** Hide a plan from this account's dashboard. The plan and its versions stay stored. False when the request failed. */
  async function deletePlan(plan: DashboardPlan): Promise<boolean> {
    const response = await fetch(`/api/account/plans/${encodeURIComponent(plan.id)}`, {
      method: "DELETE",
      credentials: "include",
    }).catch(() => null);
    if (!response?.ok) return false;
    setShift("swap");
    // Drop the row now. The next read confirms it.
    queryClient.setQueriesData<DashboardResult>({ queryKey: ["account-dashboard"] }, (current) =>
      current
        ? { ...current, body: { ...current.body, plans: current.body.plans.filter((row) => row.id !== plan.id) } }
        : current,
    );
    void queryClient.invalidateQueries({ queryKey: ["account-dashboard"] });
    return true;
  }

  const plans = payload?.plans ?? [];
  const now = Date.now();
  const reader = planReader(now);
  const count = (id: DashboardFilter) => listPlans(plans, id, reader).length;
  const rows = listPlans(plans, filter, reader);
  // Without a project on any plan there is nothing to group.
  const grouped = grouping.on && plans.some((plan) => plan.project);
  const limit = showAll ? rows.length : Math.max(ROWS_SHOWN, listPlans(rows, "waiting", reader).length);
  const shown = rows.slice(0, limit);
  const hidden = rows.length - shown.length;
  const offline = !online || offlineAt !== null;
  const loading = !payload && !error;
  const status = switching
    ? `Loading ${PERIOD_PHRASE[period]}…`
    : payload
      ? dashboardStatusLine(payload.summary)
      : error || "Loading plans…";
  // The list speaks for itself. A line shows over it only when its rows may be old.
  const notice = offlineAt ? `Offline · updated ${formatWhen(offlineAt)}` : payload && error ? "Could not refresh. These plans may be out of date." : "";

  const planRow = (plan: DashboardPlan) => (
    <PlanRow
      key={plan.id}
      plan={plan}
      now={now}
      open={openPlan === plan.id}
      onClick={(event) => rowClick(event.nativeEvent, event.currentTarget, () => toggleRow(plan.id))}
      offline={offline}
      onDelete={() => deletePlan(plan)}
      onMove={() => setMovingPlan(plan)}
    />
  );

  /**
   * One project's section, as items of the plan list: its head, its first rows, and "Show more".
   * The rows are the list's own children, so a plan that moves to another section keeps its row and
   * its focus. Rows with a question come first in a section, so the count of them is a safe limit.
   */
  const groupItems = (group: PlanGroup<DashboardPlan>) => {
    const open = !grouping.closed.includes(group.key);
    const head = <GroupHead key={`group:${group.key}`} group={group} open={open} onToggle={() => toggleGroup(group.key)} offline={offline} onManage={manageProjects} />;
    if (!open) return [head];
    const limit = fullGroups.includes(group.key) ? group.plans.length : Math.max(GROUP_ROWS_SHOWN, group.waiting);
    const hidden = group.plans.length - limit;
    const items = [head, ...group.plans.slice(0, limit).map(planRow)];
    if (hidden > 0)
      items.push(
        <li className="dash-group-more" key={`more:${group.key}`}>
          <Button
            type="button"
            variant="secondary"
            aria-label={`Show ${hidden} more in ${group.name}`}
            onClick={(event) => {
              lastShown.current = event.currentTarget.closest("li")?.previousElementSibling ?? null;
              setFullGroups([...fullGroups, group.key]);
            }}
          >
            Show {hidden} more
          </Button>
        </li>,
      );
    return items;
  };

  return (
    <>
      <HostBar
        title="Dashboard"
        label={account.user.name || account.user.email}
        actions={
          <div className="dash-tools">
            <DashboardPopover id="dash-activity" label="Activity numbers" icon={<ChartNoAxesColumn />} fixed>
              <div className="tabs" role="group" aria-label="Period">
                {PERIODS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="dash-tab"
                    aria-pressed={period === item.id}
                    aria-label={item.aria}
                    onClick={() => choosePeriod(item.id)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="status" aria-live="polite">
                {status}
              </p>
              {payload ? (
                <div className={switching ? "dash-numbers dash-pending" : "dash-numbers"}>
                  <Facts entries={summaryFacts(payload.summary, formatDuration(payload.summary.durationMs), false)} />
                </div>
              ) : null}
              <p className="dash-footnote">{LEDE}</p>
            </DashboardPopover>
            <button
              type="button"
              className="dash-icon-btn"
              aria-label={refreshing ? "Refreshing" : "Refresh"}
              title="Refresh"
              aria-busy={refreshing || undefined}
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <RefreshCcw />
            </button>
          </div>
        }
      />
      <style dangerouslySetInnerHTML={{ __html: dashboardLoadingCss() + dashboardRowsCss() }} />
      <main className="dashboard">
        <DashboardSearch
          offline={offline}
          onActiveChange={setSearching}
          statusChosen={!DASHBOARD_TABS.some((item) => item.id === filter)}
          tabs={
            <div className="dash-tabs" role="group" aria-label="Show plans">
              {DASHBOARD_TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="dash-tab"
                  aria-pressed={filter === item.id}
                  onClick={() => chooseFilter(item.id)}
                >
                  {item.label} {payload ? <span>{count(item.id)}</span> : null}
                </button>
              ))}
            </div>
          }
          statusOptions={
            <>
            <fieldset>
              <legend>Status</legend>
              {DASHBOARD_FILTERS.map((item) => (
                <label className="dash-option" key={item.id}>
                  <input
                    type="radio"
                    name="dash-status"
                    checked={filter === item.id}
                    onChange={() => chooseFilter(item.id)}
                  />
                  {item.label}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend>View</legend>
              <label className="dash-option">
                <input
                  type="checkbox"
                  checked={grouping.on}
                  onChange={(event) => {
                    setShift("swap");
                    chooseGrouping({ ...grouping, on: event.target.checked });
                  }}
                />
                Group by project
              </label>
              <button type="button" className="dash-menu-item" disabled={offline} onClick={() => manageProjects({ view: "list" })}>
                <Folder aria-hidden="true" />
                Manage projects
              </button>
            </fieldset>
            </>
          }
        />
        <section
          className={switching ? "dash-list dash-pending" : "dash-list"}
          aria-label="Plans"
          hidden={searching}
          aria-busy={loading || switching || undefined}
          data-shift={switching ? "quiet" : shift}
        >
          {notice ? (
            <p className="dash-notice" role="status">
              {notice}
            </p>
          ) : null}
          {loading ? (
            <ul className="dash-rows">
              <RowSkeletons />
            </ul>
          ) : !payload ? (
            <div className="dash-empty">
              <p>Could not read the dashboard.</p>
              <Button type="button" variant="secondary" onClick={() => void refresh()}>
                Try again
              </Button>
            </div>
          ) : rows.length === 0 ? (
            <div className="dash-empty">
              <p>{emptyPlansText(filter, period)}</p>
              {plans.length === 0 ? <p>{EMPTY_PLANS_HINT}</p> : null}
            </div>
          ) : grouped ? (
            <ul className="dash-rows" data-grouped="" key={filter} ref={listRef}>
              {groupPlans(rows, reader).flatMap(groupItems)}
            </ul>
          ) : (
            <>
              <div className="dash-list-head" aria-hidden="true">
                <span />
                <span>Plan</span>
                <span>Waiting on you</span>
                <span>Progress</span>
                <span>Last used</span>
                <span />
              </div>
              {/* Keyed by filter so each filter in a quick run fades its own rows in. */}
              <ul className="dash-rows" key={filter} ref={listRef}>
                {shown.map(planRow)}
              </ul>
              {hidden > 0 ? (
                <Button type="button" variant="secondary" className="dash-more" onClick={() => setShowAll(true)}>
                  Show {hidden} more
                </Button>
              ) : null}
            </>
          )}
        </section>
      </main>
      {managing ? (
        <ManageProjects
          start={managing}
          onChanged={projectChanged}
          onClose={() => setManaging(null)}
          finalFocus={() =>
            (managedProject.current
              ? document.querySelector<HTMLElement>(`[data-project="${CSS.escape(managedProject.current.toLowerCase())}"] .dash-group-menu`)
              : null) ?? document.querySelector<HTMLElement>('[popovertarget="dash-options"]')
          }
        />
      ) : null}
      {movingPlan ? (
        <MoveToProject
          key={movingPlan.id}
          title={movingPlan.title || "Untitled plan"}
          current={movingPlan.project ?? null}
          projects={projectNames(plans)}
          onMove={(project) => moveToProject(movingPlan, project)}
          onClose={() => setMovingPlan(null)}
        />
      ) : null}
    </>
  );
}

function isAccountPayload(value: unknown): value is AccountPayload {
  if (!value || typeof value !== "object") return false;
  const user = (value as { user?: { email?: unknown } }).user;
  return Boolean(user && typeof user.email === "string");
}

/** Placeholder rows shaped like plan rows: the ring and the title. */
function RowSkeletons() {
  return (
    <>
      {ROW_SKELETON_WIDTHS.map((width, index) => (
        <li className="row-skeleton" aria-hidden="true" key={index}>
          <span className="dash-skeleton skel-ring" />
          <span className="dash-skeleton skel-title" style={{ width }} />
        </li>
      ))}
    </>
  );
}

function Facts({ entries }: { entries: Fact[] }) {
  return (
    <dl className="dash-facts">
      {entries.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An open row's summary: the phase bar with its counts, then a few quiet lines. */
function Summary({ plan }: { plan: DashboardPlan }) {
  const asking = openQuestions(plan);
  const summary = planSummary(plan, {
    phases: phasesText(plan),
    asking,
    agentSeen: agentSeenAgo(plan.agentSeenAt),
    verdict: outcomeLabel(plan.outcome),
    started: formatWhen(plan.startedAt),
    duration: durationPhrase(plan.status, formatDuration(plan.durationMs)),
    // On the hosted app the step slot names the published version.
    version: (!plan.executionActive && plan.executionStep) || "",
  });
  const bar = phaseBar(planActivity(plan), asking, plan.phaseDone, plan.phaseTotal, plan.completionState === "in_progress");
  return (
    <div className="dash-summary">
      {bar ? <div dangerouslySetInnerHTML={{ __html: bar }} /> : null}
      <p className="dash-counts">
        <span>{summary.phases}</span>
        <span>{summary.answers}</span>
      </p>
      <div className="dash-quiet">
        {summary.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </div>
  );
}

/** A project's section head and its menu. Collapsed, it still says how many questions wait inside. */
function GroupHead({
  group,
  open,
  onToggle,
  offline,
  onManage,
}: {
  group: PlanGroup<DashboardPlan>;
  open: boolean;
  onToggle: () => void;
  offline: boolean;
  onManage: (view: ProjectsView) => void;
}) {
  return (
    <li className="dash-group" data-menu={group.key ? "" : undefined} data-project={group.key}>
      <h2>
        <button
          type="button"
          className="dash-group-toggle"
          aria-expanded={open}
          onClick={(event) => {
            if (!event.defaultPrevented) onToggle();
          }}
        >
          <span className="dash-group-name">{group.name}</span>
          <span className="dash-group-count" aria-hidden="true">
            {group.plans.length}
          </span>
          <span className="dash-sr">{plansText(group.plans.length)}</span>
          {!open && group.questions > 0 ? <span className="dash-ask">{questionsText(group.questions)}</span> : null}
          <span className="dash-group-chevron" aria-hidden="true">
            <ChevronDown />
          </span>
        </button>
      </h2>
      {group.key ? (
        <DropdownMenu>
          <DropdownMenuTrigger className="dash-group-menu" aria-label={`Menu for ${group.name}`} disabled={offline}>
            <Ellipsis aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="dash-project-menu" sideOffset={4}>
            <DropdownMenuItem onClick={() => onManage({ view: "edit", project: group.name })}>Rename project</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onManage({ view: "remove", project: group.name })}>Remove project</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  );
}

/**
 * One line per plan. The title opens the plan. A click anywhere else on the row, or its chevron,
 * opens the full title, every fact, and the actions in place. The contents stay until a closing row
 * has shrunk.
 */
function PlanRow({
  plan,
  now,
  open,
  onClick,
  offline,
  onDelete,
  onMove,
}: {
  plan: DashboardPlan;
  now: number;
  open: boolean;
  onClick: (event: MouseEvent<HTMLLIElement>) => void;
  offline: boolean;
  onDelete: () => Promise<boolean>;
  onMove: () => void;
}) {
  const activity = planActivity(plan);
  const asking = openQuestions(plan);
  const title = plan.title || "Untitled plan";
  const used = usedAgo(lastUsedAt(plan, now), now);
  // A finished plan has no page to open, so its name is plain text.
  const openUrl = plan.status === "running" ? safeHttpUrl(plan.url) : "";
  const foldId = `dash-plan-${plan.id}`;
  const fold = useRef<HTMLDivElement>(null);
  const [filled, setFilled] = useState(open);
  if (open && !filled) setFilled(true);

  /** Drops the contents of a closed row once it no longer moves. With reduced motion that is at once. */
  function endFold() {
    if (!open && fold.current?.getAnimations().length === 0) setFilled(false);
  }
  useLayoutEffect(endFold, [open]);

  return (
    <li
      className="dash-row"
      data-asking={asking > 0 ? "" : undefined}
      data-open={open ? "" : filled ? "closing" : undefined}
      onClick={onClick}
    >
      <div className="dash-row-head">
        <span
          className="dash-ring"
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: progressRing(activity, asking, ringFraction(plan)) }}
        />
        <div className="dash-row-name">
          <span className="dash-row-title">{openUrl ? <a href={openUrl}>{title}</a> : title}</span>
        </div>
        <span className="dash-row-ask">{asking > 0 ? <span className="dash-ask">{questionsText(asking)}</span> : null}</span>
        <span className="dash-row-phases">{phasesText(plan)}</span>
        <span className="dash-row-when">
          {used}
          {used === "Now" ? null : <span className="dash-wide"> ago</span>}
        </span>
        <span className="dash-sr">{statusLabel(plan)}</span>
        <button
          type="button"
          className="dash-chevron"
          aria-label={`Details for ${title}`}
          aria-expanded={open}
          aria-controls={foldId}
        >
          <ChevronDown />
        </button>
      </div>
      <div className="dash-row-fold" id={foldId} ref={fold} onTransitionEnd={endFold} onTransitionCancel={endFold}>
        <div className="dash-row-clip">
          {filled ? (
            <div className="dash-row-body">
              <Summary plan={plan} />
              <PlanRowActions
                openUrl={openUrl}
                title={title}
                offline={offline}
                planId={plan.id}
                showVersions={Boolean(plan.id && plan.historyUrl)}
                onDelete={onDelete}
                onMove={onMove}
                inert={!open}
              />
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}
