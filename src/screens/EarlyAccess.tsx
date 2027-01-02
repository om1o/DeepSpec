import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { BrandLockup } from "../components/BrandLockup";
import CloudHealthCard from "../components/CloudHealthCard";
import Button from "../components/ui/Button";
import { getCloudSyncStatus, syncFeedbackToCloud, syncWaitlistSignupToCloud } from "../services/cloudSync";
import { getEngagementData, saveFeedbackSubmission, saveWaitlistSignup } from "../services/engagement";
import type { FeedbackSubmission, WaitlistSignup } from "../types";
import { FEEDBACK_ISSUES, getFeedbackIssue, type FeedbackIssue } from "../services/feedbackDetails";
import { getLookup } from "../services/storage";
import { getAccountScope, isAccountScopeCurrent } from "../lib/accountScope";

export default function EarlyAccess() {
  const [mountedScope] = useState(getAccountScope);
  const [searchParams] = useSearchParams();
  const scanId = searchParams.get("scan");
  const reportScan = scanId ? getLookup(scanId) : null;
  const [feedbackIssue, setFeedbackIssue] = useState<FeedbackIssue | "">("");
  const [includeContext, setIncludeContext] = useState(false);
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const feedbackPending = useRef(false);
  const [sendingWaitlist, setSendingWaitlist] = useState(false);
  const waitlistPending = useRef(false);
  const reportForm = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (scanId) reportForm.current?.scrollIntoView?.({ block: "start" });
  }, [scanId]);
  const [stats, setStats] = useState(() => getEngagementData());
  const [email, setEmail] = useState("");
  const [userType, setUserType] = useState<WaitlistSignup["userType"]>("car_owner");
  const [mainProblem, setMainProblem] = useState("");
  const [feedbackCategory, setFeedbackCategory] = useState<FeedbackSubmission["category"]>("scanner");
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [waitlistStatus, setWaitlistStatus] = useState<string | null>(null);
  const [feedbackStatus, setFeedbackStatus] = useState<string | null>(null);
  const cloudSync = getCloudSyncStatus("submissions");
  const cloudStatusMessage = cloudSync.message;
  const demandSignals = useMemo(
    () => [
      { label: "Local waitlist entries", value: String(stats.waitlist.length) },
      { label: "Feedback notes", value: String(stats.feedback.length) },
      { label: "Cloud sync", value: cloudSync.configured ? "On" : "Off" },
    ],
    [cloudSync.configured, stats],
  );

  async function handleWaitlistSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (waitlistPending.current || !isAccountScopeCurrent(mountedScope)) return;
    const result = saveWaitlistSignup({ email, mainProblem, userType });

    if (!result.ok) {
      setWaitlistStatus(result.message);
      return;
    }

    setEmail("");
    setMainProblem("");
    setStats(getEngagementData());

    if (!result.value) {
      setWaitlistStatus("Saved on this device. Cloud sync skipped this entry.");
      return;
    }

    if (!cloudSync.configured) {
      setWaitlistStatus("Saved on this device. Cloud sync is off for this build.");
      return;
    }

    setWaitlistStatus("Saved on this device. Syncing.");
    waitlistPending.current = true;
    setSendingWaitlist(true);
    try {
      const syncResult = await syncWaitlistSignupToCloud(result.value);
      if (isAccountScopeCurrent(mountedScope)) {
        setWaitlistStatus(syncResult.ok ? "Saved on this device and synced to cloud." : `Saved on this device. ${syncResult.message}`);
      }
    } catch {
      if (isAccountScopeCurrent(mountedScope)) setWaitlistStatus("Saved on this device. Cloud delivery could not be confirmed.");
    } finally {
      waitlistPending.current = false;
      setSendingWaitlist(false);
    }
  }

  async function handleFeedbackSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (feedbackPending.current || !isAccountScopeCurrent(mountedScope)) return;
    const result = saveFeedbackSubmission({
      issue: feedbackIssue || undefined,
      context: includeContext && reportScan ? { scanId: reportScan.id, predictedPart: reportScan.result?.partName ?? "" } : undefined,
      category: feedbackCategory,
      contactEmail,
      message: feedbackMessage,
    });

    if (!result.ok) {
      setFeedbackStatus(result.message);
      return;
    }

    setFeedbackMessage("");
    setStats(getEngagementData());

    if (!result.value) {
      setFeedbackStatus("Feedback saved on this device. Cloud sync skipped it.");
      return;
    }

    if (!cloudSync.configured) {
      setFeedbackStatus("Feedback saved on this device. Cloud sync is off for this build.");
      return;
    }

    setFeedbackStatus("Feedback saved on this device. Syncing.");
    feedbackPending.current = true;
    setSendingFeedback(true);
    try {
      const syncResult = await syncFeedbackToCloud(result.value);
      if (isAccountScopeCurrent(mountedScope)) {
        setFeedbackStatus(`Feedback saved on this device. ${syncResult.message}`);
      }
    } catch {
      if (isAccountScopeCurrent(mountedScope)) setFeedbackStatus("Feedback saved on this device. Cloud delivery could not be confirmed.");
    } finally {
      feedbackPending.current = false;
      setSendingFeedback(false);
    }
  }

  return (
    <main className="min-h-dvh bg-[var(--ds-page)] px-4 pb-8 pt-[max(18px,env(safe-area-inset-top))] text-slate-950">
      <div className="mx-auto w-full max-w-md">
        <header className="flex flex-wrap items-center justify-between gap-3 text-[var(--ds-fg-1)]">
          <div className="min-w-0">
            <BrandLockup />
            <h1 className="mt-2 text-2xl font-extrabold tracking-tight">Early access</h1>
          </div>
          <Link to="/scan" className="inline-flex min-h-11 items-center rounded-full bg-[var(--ds-accent)] px-4 py-2 text-sm font-bold text-white shadow-sm">
            Scan
          </Link>
          <Link to="/pricing" className="inline-flex min-h-11 items-center rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-900 shadow-sm">
            Pricing
          </Link>
        </header>

        <section className="mt-6 rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-sm font-bold text-[var(--ds-accent)]">The visual layer for parts</p>
          <h2 className="mt-2 text-2xl font-extrabold tracking-tight">Point, isolate, identify.</h2>
          <p className="mt-3 text-sm leading-6 text-neutral-500">
            Photograph a car part or upload an image. DeepSpec suggests what it could be and what to check next.
          </p>
        </section>

        <form className="mt-4 rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm" onSubmit={handleWaitlistSubmit}>
          <h2 className="text-lg font-extrabold tracking-tight">Join the waitlist</h2>
          <p className="mt-2 text-sm leading-6 text-neutral-500">
            {cloudSync.configured
              ? "Your entry is saved on this device first. We’ll confirm when it reaches the private waitlist."
              : "Cloud sync is off. Your entry will stay on this device and won’t reach the private waitlist."}
          </p>
          <label className="mt-4 block">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-neutral-600">Email</span>
            <input
              className="mt-2 h-12 w-full rounded-2xl border border-slate-200 bg-white px-3 text-base text-slate-950 outline-none placeholder:text-slate-600 focus:border-[var(--ds-accent)]"
              inputMode="email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              type="email"
              value={email}
            />
          </label>
          <label className="mt-4 block">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-neutral-600">I am a</span>
            <select
              className="mt-2 h-12 w-full rounded-2xl border border-slate-200 bg-white px-3 text-base text-slate-950 outline-none focus:border-[var(--ds-accent)]"
              onChange={(event) => setUserType(event.target.value as WaitlistSignup["userType"])}
              value={userType}
            >
              <option value="car_owner">Car owner</option>
              <option value="van_life">Van life owner</option>
              <option value="used_car_buyer">Used car buyer</option>
              <option value="weekend_wrencher">Weekend wrenching beginner</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="mt-4 block">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-neutral-600">What should Deep Spec solve?</span>
            <textarea
              className="mt-2 min-h-24 w-full resize-none rounded-2xl border border-slate-200 bg-white p-3 text-base leading-6 text-slate-950 outline-none placeholder:text-slate-600 focus:border-[var(--ds-accent)]"
              maxLength={240}
              onChange={(event) => setMainProblem(event.target.value)}
              placeholder="ID an unmarked part fast, before I order the wrong one."
              value={mainProblem}
            />
          </label>
          {waitlistStatus ? <p role="status" className="mt-3 text-sm font-semibold text-[var(--ds-accent)]">{waitlistStatus}</p> : null}
          <Button className="mt-4 w-full" type="submit" disabled={sendingWaitlist}>
            {sendingWaitlist ? "Saving entry…" : "Save waitlist entry"}
          </Button>
        </form>

        <form ref={reportForm} id="feedback" className="mt-4 rounded-[24px] border border-slate-200 bg-white p-5 shadow-sm" onSubmit={handleFeedbackSubmit}>
          <h2 className="text-lg font-extrabold tracking-tight">Send product feedback</h2>
          <p className="mt-2 text-sm leading-6 text-neutral-500">
            Tell us what would make Deep Spec worth keeping in the bay. Saved on this device first, synced when cloud is on.
          </p>
          <label className="mt-4 block">
            <span className="text-sm font-bold">What went wrong?</span>
            <select
              className="mt-2 h-12 w-full rounded-2xl border border-slate-200 bg-white px-3 text-base text-slate-950"
              value={feedbackIssue}
              onChange={(event) => setFeedbackIssue(event.target.value as FeedbackIssue | "")}
            >
              <option value="">General feedback</option>
              {FEEDBACK_ISSUES.map((issue) => <option key={issue.id} value={issue.id}>{issue.label}</option>)}
            </select>
          </label>
          {reportScan ? (
            <label className="mt-4 flex items-start gap-3 text-sm leading-6">
              <input className="mt-1" type="checkbox" checked={includeContext} onChange={(event) => setIncludeContext(event.target.checked)} />
              <span>Include scan ID and prediction ({reportScan.result?.partName || "no prediction"}). No photo or chat is attached.</span>
            </label>
          ) : null}
          <p className="mt-2 text-xs leading-5 text-neutral-500">Choose a problem for a quick report. Details are optional when a problem is selected. Reporting does not give permission to train on your photos.</p>
          <label className="mt-4 block">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-neutral-600">Topic</span>
            <select
              className="mt-2 h-12 w-full rounded-2xl border border-slate-200 bg-white px-3 text-base text-slate-950 outline-none focus:border-[var(--ds-accent)]"
              onChange={(event) => setFeedbackCategory(event.target.value as FeedbackSubmission["category"])}
              value={getFeedbackIssue(feedbackIssue)?.category ?? feedbackCategory}
              disabled={Boolean(feedbackIssue)}
            >
              <option value="scanner">Scanner</option>
              <option value="ai_result">AI result</option>
              <option value="chat">Follow-up chat</option>
              <option value="business">Would pay for</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label className="mt-4 block">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-neutral-600">Feedback</span>
            <textarea
              className="mt-2 min-h-28 w-full resize-none rounded-2xl border border-slate-200 bg-white p-3 text-base leading-6 text-slate-950 outline-none placeholder:text-slate-600 focus:border-[var(--ds-accent)]"
              maxLength={feedbackIssue || includeContext ? 450 : 800}
              onChange={(event) => setFeedbackMessage(event.target.value)}
              placeholder="What worked, what got in the way, what's worth paying for."
              value={feedbackMessage}
            />
          </label>
          <label className="mt-4 block">
            <span className="text-xs font-extrabold uppercase tracking-[0.14em] text-neutral-600">Contact email optional</span>
            <input
              className="mt-2 h-12 w-full rounded-2xl border border-slate-200 bg-white px-3 text-base text-slate-950 outline-none placeholder:text-slate-600 focus:border-[var(--ds-accent)]"
              inputMode="email"
              onChange={(event) => setContactEmail(event.target.value)}
              placeholder="only if you want a follow-up"
              type="email"
              value={contactEmail}
            />
          </label>
          {feedbackStatus ? <p role="status" className="mt-3 text-sm font-semibold text-[var(--ds-accent)]">{feedbackStatus}</p> : null}
          <Button className="mt-4 w-full" type="submit" disabled={sendingFeedback}>
            {sendingFeedback ? "Sending feedback…" : "Save feedback"}
          </Button>
        </form>

        <details className="mt-4 rounded-[24px] border border-slate-200 bg-white px-5 py-2 shadow-sm">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-bold">Device data and cloud connection</summary>
          <p className="mt-2 text-sm leading-6 text-neutral-600">{cloudStatusMessage}</p>
          <dl className="mt-3 space-y-2">
            {demandSignals.map((item) => (
              <div key={item.label} className="flex justify-between gap-3 text-sm">
                <dt className="text-neutral-600">{item.label}</dt>
                <dd className="font-bold">{item.value}</dd>
              </div>
            ))}
          </dl>
          <CloudHealthCard className="my-4" />
        </details>
      </div>
    </main>
  );
}
