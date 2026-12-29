import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { DashboardPage, type DashboardSource } from "../../client/dashboard/DashboardPage.tsx";
import { watchAccount } from "../../client/liveAccount.ts";
import { startOfflineEngine } from "../../client/offline/engine.ts";
import { savedPlans, syncPlans } from "../../client/offline/warmPlans.ts";
import { loadPageAccount } from "../accountLoader.ts";
import { HostBar } from "../HostBar.tsx";

/** How the dashboard reads and changes the plans of this account. */
const accountPlans = (userId: string): DashboardSource => ({
  api: "/api/account",
  local: false,
  lede: "Hosted plans for this account. The numbers follow the filter beside the view buttons. Each published version is stored on this host, and the latest 10 are kept. Loopback plans stay on your machine.",
  deleteText:
    "will be closed and its saved versions deleted, which frees their storage. The file on your machine stays, and serving it again starts the plan fresh.",
  read: async () => syncPlans(await startOfflineEngine(), userId),
  saved: async () => savedPlans(await startOfflineEngine(), userId),
  watch: watchAccount,
});

export const Route = createFileRoute("/dashboard")({
  loader: loadPageAccount,
  // Opening settings only changes the search. Keep the loaded page.
  shouldReload: ({ cause }) => cause !== "stay",
  component: HostedDashboard,
});

/** The local service's dashboard is client/dashboard/main.tsx. */
function HostedDashboard() {
  const { user } = Route.useLoaderData();
  const source = useMemo(() => accountPlans(user.id), [user.id]);
  return (
    <DashboardPage
      source={source}
      bar={(controls) => <HostBar title="Dashboard" label={user.name || user.email} actions={controls} />}
    />
  );
}
