import { createFileRoute } from "@tanstack/react-router";
import { startOfflineEngine } from "../../client/offline/engine.ts";
import { savedPlans, syncPlans, type PlansRead } from "../../client/offline/warmPlans.ts";
import { ProgressPage, type ProgressRead } from "../../client/progress/ProgressPage.tsx";
import { loadPageAccount } from "../accountLoader.ts";
import { DASHBOARD_POLL_MS } from "../dashboardPoll.ts";
import { dashboardRowsCss } from "../dashboardRows.ts";
import { HostBar } from "../HostBar.tsx";
import { progressOf } from "../planSync.ts";

const progressRead = ({ copy, ...read }: PlansRead): ProgressRead => ({ ...read, body: progressOf(copy) });

async function savedProgress(): Promise<ProgressRead | null> {
  const saved = savedPlans(await startOfflineEngine());
  return saved && progressRead(saved);
}

async function readProgress(): Promise<ProgressRead> {
  return progressRead(await syncPlans(await startOfflineEngine()));
}

export const Route = createFileRoute("/progress")({
  loader: () => loadPageAccount("/progress"),
  // Opening settings only changes the search. Keep the loaded page.
  shouldReload: ({ cause }) => cause !== "stay",
  component: Progress,
});

function Progress() {
  const account = Route.useLoaderData();
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: dashboardRowsCss() }} />
      <ProgressPage
        read={readProgress}
        saved={savedProgress}
        refreshMs={DASHBOARD_POLL_MS}
        bar={(controls) => <HostBar title="Progress" label={account.user.name || account.user.email} actions={controls} />}
      />
    </>
  );
}
