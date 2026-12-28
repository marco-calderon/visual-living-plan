import { isRedirect, redirect } from "@tanstack/react-router";
import { startOfflineEngine } from "../client/offline/engine.ts";
import { dashboardAccountDecision, isAccountNetworkFailure } from "./offlineSync.ts";
import { loadAccount, type AccountPayload } from "./planFns.ts";

function isAccountPayload(value: unknown): value is AccountPayload {
  if (!value || typeof value !== "object") return false;
  const user = (value as { user?: { email?: unknown } }).user;
  return Boolean(user && typeof user.email === "string");
}

/**
 * The signed-in account, for a page that lists its plans. Signed out goes to the login page and back
 * to `page`. Without a network, the copy this device saved.
 */
export async function loadPageAccount(page: "/dashboard" | "/progress"): Promise<AccountPayload> {
  const browser = typeof window !== "undefined";
  const online = browser ? navigator.onLine : true;
  try {
    const result = await loadAccount();
    if (
      !result.ok ||
      dashboardAccountDecision({ ok: result.ok, networkFailure: false, hasStored: false }) === "login"
    ) {
      throw redirect({ to: "/login", search: { next: page } });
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
}
