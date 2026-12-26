import { getAccountScope } from "../lib/accountScope";

export type CloudSyncPurpose = "records" | "submissions";

/** Guest records stay local. Explicit waitlist and feedback submissions use the build setting. */
export function isCloudSyncEnabled(purpose: CloudSyncPurpose = "records"): boolean {
  return import.meta.env.VITE_ENABLE_CLOUD_SYNC?.trim().toLowerCase() !== "false"
    && (purpose === "submissions" || !getAccountScope().isGuest);
}

export const CLOUD_SYNC_DISABLED_MESSAGE = "Cloud sync and cloud history are off for this build. Records saved on this device remain available here.";

export function assertCloudSyncEnabled(purpose?: CloudSyncPurpose): void {
  if (!isCloudSyncEnabled(purpose)) throw new Error(CLOUD_SYNC_DISABLED_MESSAGE);
}
