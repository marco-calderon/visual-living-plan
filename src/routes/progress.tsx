import { createFileRoute } from "@tanstack/react-router";
import { startOfflineEngine } from "../../client/offline/engine.ts";
import { ProgressPage, type ProgressRead } from "../../client/progress/ProgressPage.tsx";
import { loadPageAccount } from "../accountLoader.ts";
import { DASHBOARD_POLL_MS } from "../dashboardPoll.ts";
import { dashboardRowsCss } from "../dashboardRows.ts";
import { HostBar } from "../HostBar.tsx";
import type { ProgressPayload } from "../planSteps.ts";

/** The device store keeps this page's payload beside the dashboard's periods. */
const DEVICE_KEY = "progress";

async function savedProgress(): Promise<ProgressRead | null> {
  const engine = await startOfflineEngine();
  const saved = engine?.dashboard(DEVICE_KEY);
  return saved ? { body: saved.payload as ProgressPayload, savedAt: saved.savedAt, offline: !navigator.onLine } : null;
}

async function readProgress(): Promise<ProgressRead> {
  const engine = await startOfflineEngine();
  try {
    const response = await fetch("/api/account/progress", { cache: "no-store", credentials: "include" });
    if (!response.ok) throw new Error("Could not read the progress of your plans.");
    const body = (await response.json()) as ProgressPayload;
    engine?.rememberDashboard(DEVICE_KEY, body);
    engine?.noteNetwork(true);
    return { body, savedAt: Date.now(), offline: false };
  } catch (error) {
    // A server that answers with an error is not offline: the page keeps its rows and says so.
    if (!(error instanceof TypeError) && navigator.onLine) throw error;
    engine?.noteNetwork(false);
    const saved = await savedProgress();
    if (!saved) throw error;
    return { ...saved, offline: true };
  }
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
