import { useState } from "react";
import Button from "./ui/Button";
import { isCloudSyncEnabled } from "../services/cloudSyncPolicy";
import {
  getCloudHealthSnapshot,
  verifyCloudHealth,
  type CloudHealthCheck,
  type CloudHealthReport,
  type CloudHealthStepStatus,
} from "../services/cloudSync";

const CLOUD_HEALTH_STEPS = [
  "configured",
  "verifiedAuth",
  "storageUpload",
  "rowUpsert",
  "datasetDetails",
  "rlsIsolation",
] as const;

export default function CloudHealthCard({ className = "" }: { className?: string }) {
  const cloudSyncEnabled = isCloudSyncEnabled();
  const [report, setReport] = useState<CloudHealthReport>(() => getCloudHealthSnapshot());
  const [isChecking, setIsChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  async function handleCheckHealth() {
    setIsChecking(true);
    setCheckError(null);
    try {
      setReport(await verifyCloudHealth());
    } catch (error) {
      setCheckError(error instanceof Error ? error.message : "Cloud sync check failed.");
    } finally {
      setIsChecking(false);
    }
  }

  return (
    <section className={`rounded-[20px] border border-[var(--ds-border)] bg-[var(--ds-elevated)] p-4 ${className}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-extrabold text-[var(--ds-fg-1)]">Cloud sync</p>
          <p className="mt-2 text-sm leading-6 text-[var(--ds-fg-3)]">{report.message}</p>
        </div>
        {cloudSyncEnabled ? <StatusPill status={report.overall === "ready" ? "pass" : report.overall === "unknown" ? "unknown" : "fail"} /> : <span className="text-xs font-bold text-[var(--ds-fg-mute)]">Off</span>}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-2">
        {CLOUD_HEALTH_STEPS.map((step) => (
          <HealthRow key={step} check={report.checks[step]} disabled={step === "configured" && !cloudSyncEnabled} />
        ))}
        <div className="rounded-2xl border border-white/10 bg-[#08111B] px-3 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[var(--ds-fg-mute)]">Last checked</p>
            <StatusPill status={report.lastVerifiedAt ? "pass" : "unknown"} />
          </div>
          <p className="mt-1 text-sm leading-6 text-[var(--ds-fg-2)]">
            {report.lastVerifiedAt ? formatHealthTime(report.lastVerifiedAt) : "Never"}
          </p>
        </div>
      </div>

      <Button
        className="mt-4 w-full !border !border-[var(--ds-border)] !bg-[var(--ds-surface)] !text-[var(--ds-fg-1)] shadow-none hover:!border-[#8AC7DE]/50"
        disabled={!report.configured || isChecking}
        onClick={handleCheckHealth}
      >
        {isChecking ? "Checking..." : "Check cloud sync"}
      </Button>
      {checkError ? <p className="mt-3 text-sm font-semibold text-[var(--ds-danger-ink)]">{checkError}</p> : null}
    </section>
  );
}

function HealthRow({ check, disabled = false }: { check: CloudHealthCheck; disabled?: boolean }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-[#08111B] px-3 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[var(--ds-fg-mute)]">{check.label}</p>
        {disabled ? <span className="text-xs font-bold text-[var(--ds-fg-mute)]">Off</span> : <StatusPill status={check.status} />}
      </div>
      <p className="mt-1 text-sm leading-6 text-[var(--ds-fg-2)]">{check.message}</p>
    </div>
  );
}

function StatusPill({ status }: { status: CloudHealthStepStatus }) {
  const label = status === "pass" ? "OK" : status === "fail" ? "Blocked" : "Not checked";
  const className =
    status === "pass"
      ? "border-[var(--ds-ok-line)] bg-[var(--ds-ok-soft)] text-[#9AD4EA]"
      : status === "fail"
        ? "border-[var(--ds-danger-line)] bg-[var(--ds-danger-soft)] text-[var(--ds-danger-ink)]"
        : "border-white/15 bg-white/[0.06] text-[var(--ds-fg-3)]";

  return (
    <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] ${className}`}>
      {label}
    </span>
  );
}

function formatHealthTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
}
