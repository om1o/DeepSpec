import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getAccountScope, isAccountScopeCurrent } from "../../lib/accountScope";
import { getAIErrorMessage } from "../../services/aiService";
import { getCloudSyncStatus, syncLookupToCloud } from "../../services/cloudSync";
import { analyzeScenePart } from "../../services/scenePart";
import { createLookup } from "../../services/storage";
import type { IsolatedObject, ScanAnalysisState } from "../../types";
import { SelectedPartPicture } from "./SelectedPartPicture";

type Props = { scan: ScanAnalysisState; object: IsolatedObject; parentId?: string; disabled: boolean }
  & ({ onBack: () => void; updated?: false; actionRef?: never }
    | { updated: true; onBack?: never; actionRef: React.Ref<HTMLButtonElement> });

export function ResultScenePartCard({ scan, object, parentId, disabled, onBack, updated, actionRef }: Props) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [scope] = useState(getAccountScope);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const pending = useRef<Awaited<ReturnType<typeof analyzeScenePart>>>(null);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  async function openPart() {
    const current = () => mounted.current && isAccountScopeCurrent(scope);
    if (disabled || inFlight.current || !current()) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const analysis = pending.current ?? await analyzeScenePart(scan, object, current, parentId);
      if (!current() || !analysis) return;
      pending.current = analysis;
      const saved = createLookup(analysis.scanState, analysis.reservedId);
      if (!saved.ok) { setError(saved.message); return; }
      if (!analysis.lookupId && getCloudSyncStatus().configured) void syncLookupToCloud(saved.value).catch(() => {});
      navigate(`/result/${encodeURIComponent(saved.value.id)}${updated ? "" : "/chat"}`);
    } catch (cause) {
      if (current()) setError(getAIErrorMessage(cause));
    } finally {
      inFlight.current = false;
      if (current()) setBusy(false);
    }
  }

  if (updated && object.focusBox.width === 1 && object.focusBox.height === 1) {
    return <p role="status" className="p-3 text-sm">Choose a smaller area with Correct area to check one part.</p>;
  }
  return <section aria-label={updated ? "Check updated area" : "Selected part details"} className="space-y-3 rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
    {onBack ? <>
      <button type="button" onClick={onBack} className="min-h-11 text-sm font-bold underline">Back to all parts</button>
      <h2 className="text-xl font-black">{object.name}</h2>
      <p className="text-sm">Suggested label. Check that the highlighted area contains this part before opening its chat.</p>
    </> : null}
    <SelectedPartPicture source={scan.frame.imageBase64} object={object} preview={updated} />
    <button ref={actionRef} type="button" disabled={busy || disabled} onClick={() => void openPart()}
      className="min-h-11 w-full rounded-xl bg-[var(--ds-accent)] px-4 font-bold text-white disabled:opacity-50">
      {updated ? (busy ? "Checking area…" : "Scan updated area") : (busy ? "Opening part chat…" : "Open part chat")}
    </button>
    <p className="text-sm">{updated ? "Uses one scan the first time. Your earlier answer stays saved." : "The first visit analyzes this area using your scan allowance. Later visits reopen its conversation."}</p>
    {error && <p role="alert" className="text-sm">{error}</p>}
  </section>;
}
