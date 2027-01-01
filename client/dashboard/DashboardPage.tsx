import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChartNoAxesColumn, ChevronDown, CircleCheck, CircleQuestionMark, Ellipsis, Folder, Layers, List, ListChecks, LoaderCircle, RefreshCcw, Workflow, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { DashboardRange } from "../../src/dashboard.ts";
import { dragPlans, type PlanDragOptions } from "../../src/dashboardDrag.ts";
import {
  DASHBOARD_TABS,
  dashboardStatusLine,
  EMPTY_PLANS_HINT,
  chosenProjects,
  emptyPlansText,
  formatDuration,
  formatWhen,
  groupPlans,
  listPlans,
  movedText,
  planReader,
  plansText,
  projectChoices,
  projectNames,
  projectsText,
  withProjectKey,
  questionsText,
  readGrouping,
  readDashboardChoice,
  saveGrouping,
  saveDashboardChoice,
  sharedProject,
  summaryFacts,
  type DashboardFilter,
  type DashboardViewName,
  type Fact,
  type GroupingChoice,
  type PlanGroup,
} from "../../src/dashboardFormat.ts";
import { dashboardLoadingCss, ROW_SKELETON_WIDTHS } from "../../src/dashboardLoading.ts";
import { planChanges } from "../../src/liveChanges.ts";
import { ListMotion } from "../../src/listMotion.ts";
import { foldSection, reducedMotion, type SectionFold, zoomToView } from "../../src/dashboardMotion.ts";
import { dashboardRowsCss, GROUP_ROWS_SHOWN, keepDismissOffRows, rowClicks, ROWS_SHOWN, rowsStill } from "../../src/dashboardRows.ts";
import { inProjects } from "../../src/planProject.ts";
import type { ProgressPlan } from "../../src/planSteps.ts";
import { withLook, type ProjectLook, type ProjectLooks } from "../../src/projectLook.ts";
import { dashboardOf, plansByRange, withoutPlan, withPlansMoved, withProjectCreated, withProjectLook, withProjectRenamed, type PlanCopy } from "../../src/planSync.ts";
import type { PlansRead } from "../offline/warmPlans.ts";
import { LiveContext } from "../progress/LiveContext.ts";
import { loadDiagrams, ProgressBoard } from "../progress/lazyDiagrams.tsx";
import { BeforeCommit } from "../BeforeCommit.tsx";
import { readAgain } from "../queryClient.tsx";
import { Button } from "../ui/button.tsx";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu.tsx";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip.tsx";
import { useMinute } from "../useMinute.ts";
import { DashboardPopover } from "./DashboardPopover.tsx";
import { DashboardSearch } from "./DashboardSearch.tsx";
import { ManageProjects, type ProjectsView } from "./ManageProjects.tsx";
import { MoveToProject } from "./MoveToProject.tsx";
import { FilterMenu } from "./FilterMenu.tsx";
import { LOOK_FAILED, LookButton } from "./LookButton.tsx";
import { PlanRow } from "./PlanRow.tsx";
import { ProjectLooksContext, ProjectTile } from "./ProjectTile.tsx";
import "../execution.css";
import "../progress/progress.css";
import "./dashboard.css";

/** The same shapes and colors as the status icons in the rows. */
const TAB_ICONS: Record<DashboardFilter, LucideIcon> = {
  all: Layers,
  waiting: CircleQuestionMark,
  active: LoaderCircle,
  finished: CircleCheck,
};

/** Where the plans come from: the host of this account, or the service on this computer. */
export type DashboardSource = {
  /** Its search, plans, and projects are under this path. */
  api: "/api/account" | "/api/dashboard";
  /** The plans are on this computer: they have files and folders, and no network can be missing. */
  local: boolean;
  /** What the activity numbers count, under them. */
  lede: string;
  /** What Delete does, after the plan's name. */
  deleteText: string;
  /** Network first, then this device's copy. Throws only when neither is there. */
  read: () => Promise<PlansRead>;
  /** This device's copy, shown before the network answers. */
  saved?: () => Promise<PlansRead | null>;
  /** Reads again this often while the page is in sight. Without it, `watch` says when. */
  refreshMs?: number;
  /** Calls `read` when a plan changed, until the returned function is called. `read` answers false when it did not reach the host. */
  watch?: (read: () => Promise<boolean>) => () => void;
};

export type DashboardPageProps = {
  /** The same object for as long as the page shows the same account. */
  source: DashboardSource;
  /** The page's title bar around these controls. */
  bar: (controls: ReactNode) => ReactNode;
};

/** enter: the first rows rise in. swap: the rows fade in place. quiet: polls repaint without motion. */
type Shift = "enter" | "swap" | "quiet";

const PLANS = ["account-plans"] as const;

/** While plans are measured for the first time, the page reads again this soon. */
const MEASURING_MS = 1500;

/** The first rows have come in by then, and what changes later is live. */
const LIVE_AFTER_MS = 300;

/**
 * Every plan, by project: a line of steps for each one (General), or all the diagrams on one canvas
 * (Detailed). The hosted app and the local service show this same page.
 */
export function DashboardPage({ source, bar }: DashboardPageProps) {
  const [view, setView] = useState<DashboardViewName>("general");
  /** The filter of both views and of the activity numbers: a period, and the keys of projects. */
  const [range, setRange] = useState<DashboardRange>("day");
  const [savedProjects, setSavedProjects] = useState<string[]>([]);
  const lastProjects = useRef<string[]>([]);
  function keepProjects(projects: string[], save = true) {
    lastProjects.current = projects;
    setSavedProjects(projects);
    if (save) saveDashboardChoice({ projects });
  }
  // The server cannot read this device's choices.
  useLayoutEffect(() => {
    const saved = readDashboardChoice();
    setView(saved.view);
    setRange(saved.range);
    keepProjects(saved.projects, false);
  }, []);
  const [filter, setFilter] = useState<DashboardFilter>("all");
  const [searching, setSearching] = useState(false);
  /** The one open row. */
  const [openPlan, setOpenPlan] = useState<string | null>(null);
  /** True while rows move. */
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
  /** The plans "Move to project" asks about. */
  const [asked, setAsked] = useState<string[] | null>(null);
  /** The selected plans. Null while no selection is on. */
  const [selection, setSelection] = useState<string[] | null>(null);
  /** Drops the host has not confirmed yet. The plans already show in their new project. */
  const [drops, setDrops] = useState<Array<{ ids: string[]; project: string }>>([]);
  /** Looks the host has not confirmed yet, by project name in small letters. They show already. */
  const [newLooks, setNewLooks] = useState<Array<{ project: string; look: ProjectLook }>>([]);
  const [toast, setToast] = useState("");
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const listArea = useRef<HTMLElement>(null);
  const [managing, setManaging] = useState<ProjectsView | null>(null);
  const managingNow = useRef(managing);
  managingNow.current = managing;
  /** The project whose menu gets the focus when the dialog closes. Empty is the options button. */
  const managedProject = useRef("");
  const [shift, setShift] = useState<Shift>("enter");
  const [refreshing, setRefreshing] = useState(false);
  // The server cannot know this, and React does not correct a `disabled` it rendered, so both start the same.
  const [online, setOnline] = useState(true);
  const queryClient = useQueryClient();

  /** Plans left to measure at the last read. The quick reads stop when the number does not go down. */
  const left = useRef(Number.POSITIVE_INFINITY);
  const quick = useRef(false);
  // The hosted page reads when its host says a plan changed (`watch` below). A failed read keeps the
  // last rows.
  const dashboard = useQuery({
    queryKey: PLANS,
    queryFn: async ({ signal }) => {
      // A read that fails waits as long as any other.
      quick.current = false;
      const result = await source.read();
      const { measuring } = result.copy;
      quick.current = measuring > 0 && measuring < left.current;
      left.current = measuring || Number.POSITIVE_INFINITY;
      // A chosen project that is gone does not come back later and hide plans. A read from before a
      // change to the projects is cancelled, and knows nothing of the new name. While the dialog is open,
      // a read can know a new name before the dialog says which one it replaces.
      if (!signal.aborted && !managingNow.current && !result.offline && lastProjects.current.length > 0) {
        const { plans, projects } = dashboardOf(result.copy, "all");
        const kept = chosenProjects(lastProjects.current, projectChoices(plans, projects));
        if (kept.length < lastProjects.current.length) {
          // Another tab may have saved a choice of its own.
          const mine = readDashboardChoice().projects.join("\n") === lastProjects.current.join("\n");
          keepProjects(kept, mine);
        }
      }
      return result;
    },
    refetchInterval: () => (quick.current ? MEASURING_MS : (source.refreshMs ?? false)),
    // `watch` reads when someone comes back or the network does.
    refetchOnWindowFocus: Boolean(source.refreshMs),
    refetchOnReconnect: false,
    // The query reads this device's copy itself when the network is down.
    networkMode: "always",
  });

  useEffect(keepDismissOffRows, []);

  useEffect(() => {
    let cancelled = false;
    /** Show this device's saved copy right away, before the network answers. */
    void source.saved?.().then((saved) => {
      if (cancelled || !saved || queryClient.getQueryData(PLANS)) return;
      // updatedAt 0 keeps it stale, so the network read in flight still replaces it.
      queryClient.setQueryData<PlansRead>(PLANS, saved, { updatedAt: 0 });
    });
    return () => {
      cancelled = true;
    };
  }, [queryClient, source]);

  useEffect(() => source.watch?.(() => readAgain(queryClient, PLANS)), [queryClient, source]);
  const minute = useMinute();

  useEffect(() => {
    // The service on this computer answers without a network.
    if (source.local) return;
    function onOnline() {
      setOnline(true);
    }
    function onOffline() {
      setOnline(false);
      // Switch to this device's copy and its "Offline" line right away.
      void queryClient.refetchQueries({ queryKey: PLANS });
    }
    setOnline(navigator.onLine);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [queryClient, source]);

  function toggleRow(id: string) {
    setMoving(true);
    setOpenPlan((current) => (current === id ? null : id));
  }

  // A row opens at its full height when the diagrams are ready before the first press.
  const ready = dashboard.data !== undefined;
  useEffect(() => {
    if (!ready) return;
    const load = () => void loadDiagrams().catch(() => undefined);
    if (typeof window.requestIdleCallback !== "function") {
      const timer = window.setTimeout(load, 500);
      return () => window.clearTimeout(timer);
    }
    const waiting = window.requestIdleCallback(load, { timeout: 2000 });
    return () => window.cancelIdleCallback(waiting);
  }, [ready]);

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
  const read = dashboard.data?.copy;
  const copy = useMemo(() => read && drops.reduce((moved, drop) => withPlansMoved(moved, drop.ids, drop.project || null), read), [read, drops]);
  const looks = useMemo(() => newLooks.reduce((all, { project, look }) => withLook(all, project, look), read?.looks ?? {}), [read, newLooks]);
  // Every read and every minute count the period again: a new day may have begun.
  const latest = useMemo(() => {
    if (!copy) return null;
    const everything = dashboardOf(copy, range);
    const keys = chosenProjects(savedProjects, projectChoices(everything.plans, everything.projects));
    return keys.length > 0 ? dashboardOf(copy, range, undefined, keys) : everything;
  }, [copy, range, savedProjects, dashboard.dataUpdatedAt, minute]);
  const still = useRef(latest);
  if (!moving) still.current = latest;
  const payload = moving ? still.current : latest;
  const error = dashboard.isError ? "Could not read your plans." : "";
  const offlineAt = !dashboard.isError && dashboard.data?.offline ? dashboard.data.savedAt : null;

  // Each filter starts the window again, so a quick run of filters fades every set.
  useEffect(() => {
    if (!payload || shift === "quiet") return;
    const timer = window.setTimeout(() => setShift("quiet"), 240);
    return () => window.clearTimeout(timer);
  }, [payload, shift, filter, range, savedProjects]);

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

  // This device's copy can be days old. What the first read changes in it is not live.
  const fresh = dashboard.dataUpdatedAt > 0 && !dashboard.data?.offline;
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!fresh) return;
    const timer = window.setTimeout(() => setLive(true), LIVE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [fresh]);
  const [listMotion] = useState(() => new ListMotion());
  useEffect(() => () => listMotion.end(), [listMotion]);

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

  /** Each view draws its own toggle, at the same position, so the keyboard goes on at the new one. */
  const toggled = useRef(false);
  useLayoutEffect(() => {
    if (toggled.current) document.querySelector<HTMLElement>('.progress-views [aria-pressed="true"]')?.focus({ preventScroll: true });
    toggled.current = false;
  }, [view]);

  /** The view last asked for. It can be ahead of `view`, which changes when the browser has a picture of the old one. */
  const wanted = useRef<DashboardViewName | null>(null);
  function chooseView(next: DashboardViewName) {
    if (next === (wanted.current ?? view)) return;
    wanted.current = next;
    saveDashboardChoice({ view: next });
    const show = () =>
      flushSync(() => {
        toggled.current = wanted.current !== view;
        // The canvas has no rows to select, and no search.
        setSelection(null);
        setSearching(false);
        setOpenPlan(null);
        setView(wanted.current ?? next);
      });
    // Without plans both views say the same.
    if (allPlans.length === 0) return show();
    // The canvas itself says when its code does not arrive.
    zoomToView(next, show, next === "detailed" ? loadDiagrams().catch(() => undefined) : undefined);
  }

  function chooseFilter(next: DashboardFilter) {
    if (next === filter) return;
    setShift("swap");
    setShowAll(false);
    setFullGroups([]);
    setFilter(next);
  }

  function choosePlans(next: { range?: DashboardRange; projects?: string[] }) {
    setShift("swap");
    setShowAll(false);
    setFullGroups([]);
    if (next.range) setRange(next.range);
    if (next.projects) keepProjects(next.projects);
    if (next.range) saveDashboardChoice({ range: next.range });
  }

  function chooseGrouping(next: GroupingChoice) {
    setGrouping(next);
    saveGrouping(next);
  }

  /** The section that grows or shrinks now, and the one to start with after the next drawing. */
  const fold = useRef<SectionFold | null>(null);
  const foldNext = useRef<{ key: string; opening: boolean } | null>(null);
  /** A closed section that still shows its rows, until it has shrunk. */
  const [shrinking, setShrinking] = useState<string | null>(null);

  useLayoutEffect(() => {
    const next = foldNext.current;
    foldNext.current = null;
    if (!next || !listArea.current) return;
    const done = () => {
      fold.current = null;
      // The rows must be gone before those below them go back to their own places.
      flushSync(() => setShrinking(null));
    };
    fold.current = foldSection(listArea.current, next.key, next.opening, done);
    if (!fold.current) setShrinking(null);
  }, [grouping]);

  function toggleGroup(key: string) {
    const opening = grouping.closed.includes(key);
    listMotion.end();
    const turning = fold.current?.key === key;
    if (turning) fold.current?.turn();
    else {
      fold.current?.end();
      if (!reducedMotion()) foldNext.current = { key, opening };
    }
    if (!opening && (turning || foldNext.current)) setShrinking(key);
    setMoving(true);
    const closed = grouping.closed.includes(key) ? grouping.closed.filter((other) => other !== key) : [...grouping.closed, key];
    chooseGrouping({ ...grouping, closed });
  }

  function manageProjects(view: ProjectsView) {
    managedProject.current = "project" in view ? view.project : "";
    document.getElementById("dash-options")?.hidePopover();
    setManaging(view);
  }

  /** Show a change at once. The next read confirms it. */
  async function show(change: (copy: PlanCopy) => PlanCopy) {
    // A read that began before the change would bring the old rows back.
    await queryClient.cancelQueries({ queryKey: PLANS });
    queryClient.setQueryData<PlansRead>(PLANS, (current) => (current ? { ...current, copy: change(current.copy) } : current));
    void queryClient.invalidateQueries({ queryKey: PLANS });
  }

  /** Projects made since the page opened. They show without plans in every period, so the person sees them. */
  const [justMade, setJustMade] = useState<string[]>([]);
  async function projectChanged(project: string, name: string | null, look?: ProjectLook) {
    if (name === project) return show((copy) => (look ? withProjectLook(copy, project, look) : copy));
    const from = project.toLowerCase();
    const to = (name ?? "").toLowerCase();
    if (managedProject.current) managedProject.current = name ?? "";
    // Show where the plans went, also when that section was collapsed.
    chooseGrouping({ ...grouping, closed: grouping.closed.filter((key) => key !== from && key !== to) });
    if (savedProjects.includes(from)) {
      // The plans of a removed project go to "No project". Without a plan, only its name goes.
      const nothing = name === null && inProjects(allPlans, [from]).length === 0;
      keepProjects(nothing ? savedProjects.filter((key) => key !== from) : withProjectKey(savedProjects, project, name));
    }
    setJustMade((names) => withProjectKey(names, project, name).filter(Boolean));
    await show((copy) => withProjectRenamed(copy, project, name, look));
  }

  async function projectCreated(name: string, look: ProjectLook) {
    chooseGrouping({ on: true, closed: grouping.closed.filter((key) => key !== name.toLowerCase()) });
    // The new project shows also when only some are chosen.
    if (chosen.length > 0) keepProjects([...chosen, name.toLowerCase()]);
    setJustMade((names) => [...names, name.toLowerCase()]);
    await show((copy) => withProjectCreated(copy, name, look));
  }

  /** The look requests, one after the other, so the last choice is the one the host keeps. */
  const lookRequests = useRef(Promise.resolve());
  const lastLooks = useRef(new Map<string, ProjectLook>());

  /** Shows a project's new look at once, and saves it. False when that failed. */
  function chooseLook(project: string, look: ProjectLook): Promise<boolean> {
    const key = project.toLowerCase();
    lastLooks.current.set(key, look);
    setNewLooks((current) => [...current.filter((other) => other.project !== key), { project: key, look }]);
    const saved = lookRequests.current.then(async () => {
      // A newer choice is waiting.
      if (lastLooks.current.get(key) !== look) return true;
      const response = await fetch(`${source.api}/projects`, {
        method: "PUT",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project, look }),
        signal: AbortSignal.timeout(20_000),
      }).catch(() => null);
      if (response?.ok) await show((copy) => withProjectLook(copy, project, look));
      const failed = !response?.ok && lastLooks.current.get(key) === look;
      if (failed) setToast(LOOK_FAILED);
      setNewLooks((current) => current.filter((other) => other.look !== look));
      return !failed;
    });
    lookRequests.current = saved.then(
      () => undefined,
      () => undefined,
    );
    return saved;
  }

  /** Show where plans go, also when that section is collapsed or cut short. */
  function openSection(project: string | null) {
    const key = (project ?? "").toLowerCase();
    if (grouping.closed.includes(key)) chooseGrouping({ ...grouping, closed: grouping.closed.filter((other) => other !== key) });
    setFullGroups((full) => (full.includes(key) ? full : [...full, key]));
  }

  /** Moves the host has not answered yet. */
  const openMoves = useRef<Array<{ ids: string[]; done: Promise<boolean> }>>([]);

  /**
   * Move plans to a project, or to none when it is empty. False when the request failed. A plan that
   * is moved again waits for its move before, so the last choice is the one the host keeps.
   */
  function moveToProject(ids: string[], name: string, dropped = false): Promise<boolean> {
    const before = openMoves.current.filter((move) => move.ids.some((id) => ids.includes(id)));
    const done = Promise.allSettled(before.map((move) => move.done)).then(() => sendMove(ids, name, dropped));
    const move = { ids, done };
    openMoves.current.push(move);
    const close = () => {
      openMoves.current = openMoves.current.filter((other) => other !== move);
    };
    done.then(close, close);
    return done;
  }

  async function sendMove(ids: string[], name: string, dropped: boolean): Promise<boolean> {
    const response = await fetch(`${source.api}/projects/plans`, {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ plans: ids, project: name || null }),
    }).catch(() => null);
    if (!response?.ok) return false;
    const { project, plans: moved } = (await response.json()) as { project: string | null; plans: string[] };
    if (moved.length === 0) return false;
    // A drop opened its section already.
    if (!dropped) openSection(project);
    await show((copy) => withPlansMoved(copy, moved, project));
    // The selection is done when its plans moved. A drag of another plan leaves it.
    setSelection((selected) => (selected?.some((id) => ids.includes(id)) ? null : selected));
    setToast(movedText(moved.length, project));
    return true;
  }

  /** Take a plan off the dashboard. False when the request failed. */
  async function deletePlan(plan: ProgressPlan): Promise<boolean> {
    const response = await fetch(`${source.api}/plans/${encodeURIComponent(plan.id)}`, {
      method: "DELETE",
      credentials: "include",
    }).catch(() => null);
    if (!response?.ok) return false;
    await show((copy) => withoutPlan(copy, plan.id));
    return true;
  }

  const allPlans = useMemo(() => payload?.plans ?? [], [payload]);
  const choices = useMemo(() => projectChoices(allPlans, payload?.projects), [allPlans, payload]);
  const chosen = useMemo(() => chosenProjects(savedProjects, choices), [savedProjects, choices]);
  const chosenNames = choices.filter((choice) => chosen.includes(choice.key)).map((choice) => choice.name);
  const everyProject = useMemo(() => plansByRange(allPlans), [allPlans]);
  const inRange = useMemo(() => plansByRange(inProjects(allPlans, chosen)), [allPlans, chosen]);
  /** Another filter shows other rows, not the same ones moved. */
  const filterKey = `${range}:${chosen.join("\n")}`;
  /** The plans of the chosen period and projects. Both views and the tabs' counts have only these. */
  const plans = inRange[range];
  const projects = projectNames(allPlans, payload?.projects);
  /** Selected plans that are still there. */
  const selected = selection?.filter((id) => allPlans.some((plan) => plan.id === id)) ?? [];
  const plansOf = (ids: string[]) => allPlans.filter((plan) => ids.includes(plan.id));
  const nameOf = (ids: string[]) => (ids.length === 1 ? plansOf(ids)[0]?.title || "Untitled plan" : plansText(ids.length));
  const now = Date.now();
  const reader = planReader(now);
  // The canvas has every plan of the filter. It is laid out again only when the plans change.
  const board = useMemo(() => {
    const read = planReader(Date.now());
    return groupPlans(listPlans(plans, "all", read), read);
  }, [plans]);
  const detailed = view === "detailed" && allPlans.length > 0;
  /** Only the plans changed in it, so what is another now is a live change. */
  const place = [filter, filterKey, grouping.on, searching, detailed, live && shift === "quiet"].join("|");
  const count = (id: DashboardFilter) => listPlans(plans, id, reader).length;
  const rows = listPlans(plans, filter, reader);
  // Without a project on any plan there is nothing to group.
  /** Projects the person made have a section also without a plan. */
  const made = (payload?.projects ?? []).filter((project) => project.created);
  const grouped = grouping.on && (made.length > 0 || allPlans.some((plan) => plan.project));
  // An empty project has nothing to wait on, work on, or finish, and was not used in a period, so only All shows it. Any
  // period does when the person just made it, or when there is no plan at all.
  const emptyShown = made
    // A project just made that got older plans since is out of the period, as they are.
    .filter((project) => range === "all" || allPlans.length === 0 || (project.plans === 0 && justMade.includes(project.name.toLowerCase())))
    .map((project) => project.name)
    .filter((name) => filter === "all" && (chosen.length === 0 || chosen.includes(name.toLowerCase())));
  const groups = grouped ? groupPlans(rows, reader, emptyShown) : [];
  /** The rows in their order. A read that changes neither it nor a step lets a movement go on. */
  const order = grouped ? groups.map((group) => [group.key, ...group.plans.map((plan) => plan.id)].join(" ")).join("|") : rows.map((plan) => plan.id).join(" ");
  const drawn = useMemo(() => ({ plans, place, order }), [plans, place, order]);
  const limit = showAll ? rows.length : Math.max(ROWS_SHOWN, listPlans(rows, "waiting", reader).length);
  const shown = rows.slice(0, limit);
  const hidden = rows.length - shown.length;
  const offline = !online || offlineAt !== null;
  const loading = !payload && !error;
  const status = payload ? [dashboardStatusLine(payload.summary), ...(chosenNames.length > 0 ? [projectsText(chosenNames)] : [])].join(" · ") : error || "Loading plans…";
  // The list speaks for itself. A line shows over it only when its rows may be old.
  const notice = offlineAt ? `Offline · updated ${formatWhen(offlineAt)}` : payload && error ? "Could not refresh. These plans may be out of date." : "";

  function startSelection() {
    document.getElementById("dash-options")?.hidePopover();
    setOpenPlan(null);
    setSelection([]);
  }

  function toggleSelected(id: string) {
    setSelection((current) => (current?.includes(id) ? current.filter((other) => other !== id) : [...(current ?? []), id]));
  }

  function endSelection() {
    setSelection(null);
    optionsButton()?.focus({ preventScroll: true });
  }

  const selecting = selection !== null;
  // The options menu is gone when a selection starts from it, so the keyboard goes on at the first check.
  useEffect(() => {
    if (selecting && !listArea.current?.contains(document.activeElement)) {
      listArea.current?.querySelector<HTMLElement>(".dash-check input")?.focus({ preventScroll: true });
    }
  }, [selecting]);
  useEffect(() => {
    if (!selecting) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"], [role="menu"], :popover-open')) return;
      if (event.target instanceof Element && event.target.closest(".dash-search input")) return;
      endSelection();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [selecting]);

  // The listeners stay while the page does. They read what is on screen when a drag starts.
  const dragging = useRef<PlanDragOptions | null>(null);
  dragging.current = {
    enabled: () => !offline && !asked && !managing,
    plansWith: (id) => (selected.includes(id) ? selected : [id]),
    home: (ids) => sharedProject(plansOf(ids)),
    onPress: () => setMoving(true),
    onLift: () => listMotion.end(),
    onDrop: (ids, project) => {
      const drop = { ids, project };
      // Drawn now, not after the answer, so the rows glide from where they were let go.
      flushSync(() => {
        setMoving(false);
        openSection(project);
        setDrops((current) => [...current, drop]);
      });
      // Until they are there, other changes wait.
      setMoving(true);
      void moveToProject(ids, project, true).catch(() => false).then((ok) => {
        setDrops((current) => current.filter((other) => other !== drop));
        if (!ok) setToast(ids.length === 1 ? "Could not move the plan. Try again." : "Could not move the plans. Try again.");
      });
    },
  };
  useEffect(() => {
    const now = () => dragging.current!;
    if (!listArea.current) return;
    const stopHolding = listMotion.holdForPress(listArea.current);
    const stopDragging = dragPlans(listArea.current, {
      enabled: () => now().enabled(),
      plansWith: (id) => now().plansWith(id),
      home: (ids) => now().home(ids),
      onPress: () => now().onPress?.(),
      onLift: () => now().onLift?.(),
      onDrop: (ids, project) => now().onDrop(ids, project),
    });
    return () => {
      stopHolding();
      stopDragging();
    };
    // The list is not there while the canvas is.
  }, [detailed, listMotion]);

  function clickRow(event: MouseEvent<HTMLLIElement>, id: string) {
    if (event.defaultPrevented) return;
    if (selecting) return toggleSelected(id);
    rowClick(event.nativeEvent, event.currentTarget, () => toggleRow(id));
  }

  const planRow = (plan: ProgressPlan) => (
    <PlanRow
      key={plan.id}
      plan={plan}
      now={now}
      open={openPlan === plan.id}
      selected={selecting ? selected.includes(plan.id) : null}
      onClick={(event) => clickRow(event, plan.id)}
      offline={offline}
      local={source.local}
      measuring={(copy?.measuring ?? 0) > 0}
      deleteText={source.deleteText}
      onDelete={() => deletePlan(plan)}
      onMove={() => setAsked([plan.id])}
    />
  );

  /**
   * One project's section, as items of the plan list: its head, its first rows, and "Show more".
   * The rows are the list's own children, so a plan that moves to another section keeps its row and
   * its focus. Rows with a question come first in a section, so the count of them is a safe limit.
   */
  const groupItems = (group: PlanGroup<ProgressPlan>) => {
    const open = !grouping.closed.includes(group.key);
    const head = <GroupHead key={`group:${group.key}`} group={group} open={open} onToggle={() => toggleGroup(group.key)} offline={offline} onManage={manageProjects} looks={looks} onLook={(look) => chooseLook(group.name, look)} />;
    if (!open && shrinking !== group.key) return [head];
    if (group.plans.length === 0)
      return [
        head,
        <li className="dash-group-empty" key={`empty:${group.key}`}>
          {made.some((project) => project.name.toLowerCase() === group.key && project.plans > 0) ? "No plans in the last 30 days." : "No plans yet."}{" "}
          <span className="dash-mouse-only">Drag a plan here.</span>
          <span className="dash-touch-only">Hold a plan, then drag it here.</span>
        </li>,
      ];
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

  const viewButtons = (
    <div className="progress-views" role="group" aria-label="View">
      <Tooltip>
        <TooltipTrigger render={<button type="button" aria-label="General" aria-pressed={view === "general"} onClick={() => chooseView("general")} />}>
          <List aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="bottom">General</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-label="Detailed"
              aria-pressed={view === "detailed"}
              onPointerEnter={() => void loadDiagrams().catch(() => undefined)}
              onClick={() => chooseView("detailed")}
            />
          }
        >
          <Workflow aria-hidden="true" />
        </TooltipTrigger>
        <TooltipContent side="bottom">Detailed</TooltipContent>
      </Tooltip>
    </div>
  );

  /** At the same position in both views. */
  const views = (
    <div className="dash-lens">
      <FilterMenu
        range={range}
        counts={payload ? { all: inRange.all.length, day: inRange.day.length, week: inRange.week.length, month: inRange.month.length } : null}
        onRange={(next) => choosePlans({ range: next })}
        projects={choices.map((choice) => ({ ...choice, plans: inProjects(everyProject[range], [choice.key]).length }))}
        chosen={chosen}
        onProjects={(keys) => choosePlans({ projects: keys })}
      />
      {viewButtons}
    </div>
  );

  const empty = (
    <div className="dash-empty">
      <p>{emptyPlansText(detailed ? "all" : filter, allPlans.length > 0 ? range : "all", chosenNames)}</p>
      {allPlans.length === 0 ? <p>{EMPTY_PLANS_HINT}{source.local ? <> <a href="/agents">Connect an agent</a></> : null}</p> : null}
      {allPlans.length > 0 && plans.length === 0 ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            choosePlans({ range: "all", projects: [] });
            // This button goes away.
            document.querySelector<HTMLElement>(".dash-period")?.focus({ preventScroll: true });
          }}
        >
          Show all plans
        </Button>
      ) : null}
    </div>
  );

  const controls = (
    <div className="dash-tools">
      <DashboardPopover id="dash-activity" label="Activity numbers" icon={<ChartNoAxesColumn />} fixed>
        <p className="status" aria-live="polite">
          {status}
        </p>
        {payload ? (
          <div className="dash-numbers">
            <Facts entries={summaryFacts(payload.summary, formatDuration(payload.summary.durationMs), source.local)} />
          </div>
        ) : null}
        <p className="dash-footnote">{source.lede}</p>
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
  );

  const styles = <style dangerouslySetInnerHTML={{ __html: dashboardLoadingCss() + dashboardRowsCss() }} />;

  if (detailed)
    return (
      <ProjectLooksContext value={looks}>
        <div className="progress-page">
          {bar(controls)}
          {styles}
          <main className="progress-detailed">
            <h2 className="dash-sr">Diagrams of all plans</h2>
            <div className="progress-float">
              <div className="progress-float-bar">{views}</div>
            </div>
            {notice ? (
              <p className="progress-float-notice" role="status">
                {notice}
              </p>
            ) : null}
            {/* Each filter opens on its own content, not where the last one was moved to. */}
            {plans.length > 0 ? (
              <LiveContext value={live}>
                <ProgressBoard key={filterKey} groups={board} />
              </LiveContext>
            ) : (
              empty
            )}
          </main>
        </div>
      </ProjectLooksContext>
    );

  return (
    <ProjectLooksContext value={looks}>
      <div className="progress-page">
        {bar(controls)}
        {styles}
        <BeforeCommit
          value={drawn}
          before={(last, next) => {
            const area = listArea.current;
            if (!area) return null;
            if (last.place === next.place && next.place.endsWith("true")) {
              const changes = planChanges(last.plans, next.plans);
              return changes.size === 0 && last.order === next.order ? null : listMotion.before(area, changes);
            }
            listMotion.end();
            return null;
          }}
          after={(picture) => listArea.current && listMotion.after(listArea.current, picture)}
        />
        <main className="dashboard">
          <DashboardSearch
            offline={offline}
            api={source.api}
            onActiveChange={setSearching}
            views={views}
            tabs={
              <div className="dash-tabs" role="group" aria-label="Show plans">
                {DASHBOARD_TABS.map((item) => {
                  const Icon = TAB_ICONS[item.id];
                  const plansIn = payload ? count(item.id) : null;
                  return (
                    <Tooltip key={item.id}>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            className="dash-tab"
                            data-filter={item.id}
                            aria-label={plansIn === null ? item.label : `${item.label} ${plansIn}`}
                            aria-pressed={filter === item.id}
                            onClick={() => chooseFilter(item.id)}
                          />
                        }
                      >
                        <Icon aria-hidden="true" />
                        {plansIn === null ? null : <span>{plansIn}</span>}
                      </TooltipTrigger>
                      <TooltipContent side="bottom">{item.label}</TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            }
            viewOptions={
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
                <button type="button" className="dash-menu-item" disabled={offline || searching || selecting || rows.length === 0} onClick={startSelection}>
                  <ListChecks aria-hidden="true" />
                  Select plans
                </button>
              </fieldset>
            }
          />
          <section
            ref={listArea}
            data-selecting={selecting ? "" : undefined}
            className="dash-list"
            aria-label="Plans"
            hidden={searching}
            aria-busy={loading || undefined}
            data-shift={shift}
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
                <p>Could not read your plans.</p>
                <Button type="button" variant="secondary" onClick={() => void refresh()}>
                  Try again
                </Button>
              </div>
            ) : rows.length === 0 && groups.length === 0 ? (
              empty
            ) : grouped ? (
              <ul className="dash-rows" data-grouped="" key={`${filter}:${filterKey}`} ref={listRef}>
                <LiveContext value={live}>{groups.flatMap(groupItems)}</LiveContext>
              </ul>
            ) : (
              <>
                {/* Keyed by tab and filter so each one in a quick run fades its own rows in. */}
                <ul className="dash-rows" key={`${filter}:${filterKey}`} ref={listRef}>
                  <LiveContext value={live}>{shown.map(planRow)}</LiveContext>
                </ul>
                {hidden > 0 ? (
                  <Button type="button" variant="secondary" className="dash-more" onClick={() => setShowAll(true)}>
                    Show {hidden} more
                  </Button>
                ) : null}
              </>
            )}
            {plans.length > 0 && range === "all" && (filter === "all" || filter === "finished") ? <p className="dash-footnote">Finished plans stay here for 30 days.</p> : null}
          </section>
          {selecting && !searching ? (
            <div className="dash-selection" role="group" aria-label="Selected plans">
              <p role="status">{selected.length} selected</p>
              <Button type="button" variant="secondary" onClick={endSelection}>
                Cancel
              </Button>
              <Button type="button" variant="primary" disabled={offline || selected.length === 0} onClick={() => setAsked(selected)}>
                Move to project
              </Button>
            </div>
          ) : null}
          <p className="dash-toast" role="status">
            {toast}
          </p>
        </main>
        {managing ? (
          <ManageProjects
            api={`${source.api}/projects`}
            start={managing}
            looksSaved={() => lookRequests.current}
            onChanged={projectChanged}
            onCreated={projectCreated}
            onClose={() => setManaging(null)}
            finalFocus={() =>
              (managedProject.current
                ? document.querySelector<HTMLElement>(`[data-project="${CSS.escape(managedProject.current.toLowerCase())}"] .dash-group-menu`)
                : null) ?? optionsButton()
            }
          />
        ) : null}
        {asked ? (
          <MoveToProject
            key={asked.join()}
            title={nameOf(asked)}
            several={asked.length > 1}
            current={sharedProject(plansOf(asked))}
            projects={projects}
            onMove={(project) => moveToProject(asked, project)}
            onClose={() => setAsked(null)}
            finalFocus={() => {
              const row = document.querySelector(`[data-plan="${CSS.escape(asked[0] ?? "")}"]`);
              // The row's own button when it is open. Otherwise what is always on the row.
              return row?.querySelector<HTMLElement>('[aria-label="Move to project"]') ?? row?.querySelector<HTMLElement>(".dash-check input, .dash-chevron") ?? optionsButton();
            }}
          />
        ) : null}
      </div>
    </ProjectLooksContext>
  );
}

function optionsButton(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[popovertarget="dash-options"]');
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

/** A project's section head and its menu. Collapsed, it still says how many questions wait inside. */
function GroupHead({
  group,
  open,
  onToggle,
  offline,
  onManage,
  looks,
  onLook,
}: {
  group: PlanGroup<ProgressPlan>;
  open: boolean;
  onToggle: () => void;
  offline: boolean;
  onManage: (view: ProjectsView) => void;
  looks: ProjectLooks;
  onLook: (look: ProjectLook) => Promise<boolean>;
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
          {group.key ? null : <ProjectTile project="" />}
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
      {group.key ? <LookButton project={group.name} looks={looks} disabled={offline} onChange={onLook} /> : null}
      {group.key ? (
        <DropdownMenu>
          <DropdownMenuTrigger className="dash-group-menu" aria-label={`Menu for ${group.name}`} disabled={offline}>
            <Ellipsis aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="dash-project-menu" sideOffset={4}>
            <DropdownMenuItem onClick={() => onManage({ view: "edit", project: group.name })}>Edit project</DropdownMenuItem>
            <DropdownMenuItem onClick={() => onManage({ view: "remove", project: group.name })}>Remove project</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </li>
  );
}
