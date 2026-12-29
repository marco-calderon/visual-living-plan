import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { startOfflineEngine } from "../../client/offline/engine.ts";
import { savedPlans, syncPlans, type PlansRead } from "../../client/offline/warmPlans.ts";
import { ProgressPage, type ProgressRead } from "../../client/progress/ProgressPage.tsx";
import { loadPageAccount } from "../accountLoader.ts";
import { DASHBOARD_POLL_MS } from "../dashboardPoll.ts";
import { dashboardRowsCss } from "../dashboardRows.ts";
import { HostBar } from "../HostBar.tsx";
import { progressOf } from "../planSync.ts";

const progressRead = ({ copy, ...read }: PlansRead): ProgressRead => ({ ...read, body: progressOf(copy) });

/** How the page reads the plans of this account. */
const progressOfAccount = (userId: string) => ({
  read: async () => progressRead(await syncPlans(await startOfflineEngine(), userId)),
  saved: async () => {
    const saved = savedPlans(await startOfflineEngine(), userId);
    return saved && progressRead(saved);
  },
});

export const Route = createFileRoute("/progress")({
  loader: () => loadPageAccount("/progress"),
  // Opening settings only changes the search. Keep the loaded page.
  shouldReload: ({ cause }) => cause !== "stay",
  component: Progress,
});

function Progress() {
  const account = Route.useLoaderData();
  const { read, saved } = useMemo(() => progressOfAccount(account.user.id), [account.user.id]);
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: dashboardRowsCss() }} />
      <ProgressPage
        read={read}
        saved={saved}
        refreshMs={DASHBOARD_POLL_MS}
        bar={(controls) => <HostBar title="Progress" label={account.user.name || account.user.email} actions={controls} />}
      />
    </>
  );
}
