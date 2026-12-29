import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { DashboardPage, type DashboardSource } from "../../client/dashboard/DashboardPage.tsx";
import { watchAccount } from "../../client/liveAccount.ts";
import { startOfflineEngine } from "../../client/offline/engine.ts";
import { savedPlans, syncPlans } from "../../client/offline/warmPlans.ts";
import { loadPageAccount } from "../accountLoader.ts";
import type { DashboardPeriod } from "../dashboard.ts";
import { HostBar } from "../HostBar.tsx";

/** How the dashboard reads and changes the plans of this account. */
const accountPlans = (userId: string): DashboardSource => ({
  api: "/api/account",
  local: false,
  lede: "Hosted plans for this account. Summaries follow the local day, week, and month. Each published version is stored on this host, and the latest 10 are kept. Loopback plans stay on your machine.",
  deleteText:
    "will be closed and its saved versions deleted, which frees their storage. The file on your machine stays, and serving it again starts the plan fresh.",
  read: async () => syncPlans(await startOfflineEngine(), userId),
  saved: async () => savedPlans(await startOfflineEngine(), userId),
  watch: watchAccount,
});

export const Route = createFileRoute("/dashboard")({
  validateSearch: (search: Record<string, unknown>): { period?: DashboardPeriod } => {
    const period = search.period;
    if (period === "day" || period === "week" || period === "month") return { period };
    return {};
  },
  loader: loadPageAccount,
  // Opening settings only changes the search. Keep the loaded page.
  shouldReload: ({ cause }) => cause !== "stay",
  component: HostedDashboard,
});

/** The local service's dashboard is client/dashboard/main.tsx. */
function HostedDashboard() {
  const { user } = Route.useLoaderData();
  const { period = "day" } = Route.useSearch();
  const navigate = useNavigate();
  const source = useMemo(() => accountPlans(user.id), [user.id]);
  return (
    <DashboardPage
      source={source}
      period={period}
      onPeriod={(next) => void navigate({ to: "/dashboard", search: { period: next }, replace: true })}
      bar={(controls) => <HostBar title="Dashboard" label={user.name || user.email} actions={controls} />}
    />
  );
}
