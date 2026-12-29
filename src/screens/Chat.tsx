import { accountStorageKey, getAccountScope, isAccountScopeCurrent, isCurrentAccountRouteState } from "../lib/accountScope";
import { mergeCloudLookup } from "../lib/lookupMerge";
import { answerPredatesSelection, currentSelectionChat } from "../lib/selectedPart";
import { COMPARE_QUESTION, MARKING_QUESTION, asksForMarking, canCompareSelection, markingTarget } from "../lib/markingQuestion";
import { PROFESSIONAL_SAFETY_ACTION, safeChatContent, withSafeGuidance } from "../lib/safetyGuidance";
import { FormEvent, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import { BrandLockup } from "../components/BrandLockup";
import { ChatMessageContent } from "../components/chat/ChatMessageContent";
import { ScanEvidencePanel } from "../components/chat/ScanEvidencePanel";
import { SelectedPartPicture } from "../components/result/SelectedPartPicture";
import { ScanSources } from "../components/result/ScanSources";
import Button from "../components/ui/Button";
import { AIServiceError, getAIErrorDetails, getAIErrorMessage, sendFollowUp, sendFollowUpDetails, type FollowUpOptions } from "../services/aiService";
import { syncLookupChatToCloud } from "../services/cloudSync";
import { isCloudSyncEnabled } from "../services/cloudSyncPolicy";
import { readCloudLookup } from "../services/cloudHistory";
import { appendChatMessages, createChatMessage, getLookup, LOOKUPS_STORAGE_KEY, saveExistingLookup } from "../services/storage";
import type { ChatMessage, Lookup } from "../types";
import "./chatWorkspace.css";

// Cloud history signs photos for one hour. Refresh before that window closes.
const CLOUD_PHOTO_REFRESH_MS = 50 * 60 * 1000;

export default function Chat() {
  const { id } = useParams();
  const scope = getAccountScope();
  return <ChatConversation key={JSON.stringify([id, scope.userId, scope.generation])} id={id} />;
}

function ChatConversation({ id }: { id: string | undefined }) {
  const cloudSyncEnabled = isCloudSyncEnabled();
  const accountScopeRef = useRef(getAccountScope());
  const isMountedRef = useRef(true);
  const [searchParams, setSearchParams] = useSearchParams();
  const { state } = useLocation();
  const readingMarking = searchParams.get("q") === MARKING_QUESTION;
  const comparing = searchParams.get("q") === COMPARE_QUESTION;
  const selectedDraft = readingMarking || comparing;
  const [initialLookup] = useState(() => id ? getLookup(id) : null);
  const [openedTarget, setOpenedTarget] = useState(() => {
    if (selectedDraft && state?.markingTarget !== undefined) {
      return isCurrentAccountRouteState(state) && typeof state.markingTarget === "string" ? state.markingTarget : "";
    }
    return initialLookup ? markingTarget(initialLookup) : undefined;
  });
  const [lookup, setLookup] = useState<Lookup | null>(initialLookup);
  const cloudEvidenceRef = useRef<{ lookup: Lookup; refreshedAt: number } | null>(null);
  const initialCloudHistoryUnavailable = Boolean(id && (!initialLookup || hasCloudPhotos(initialLookup)) && !cloudSyncEnabled);
  const [lookupLoadState, setLookupLoadState] = useState<"loading" | "ready" | "not_found" | "error">(
    initialLookup && !hasCloudPhotos(initialLookup) ? "ready" : initialCloudHistoryUnavailable ? "error" : id ? "loading" : "not_found",
  );
  const [lookupLoadError, setLookupLoadError] = useState<string | null>(
    initialCloudHistoryUnavailable ? "Cloud history is off. Open a scan whose photos are saved on this device." : null,
  );
  const [lookupLoadRetry, setLookupLoadRetry] = useState(0);
  const [question, setQuestion] = useState(() => searchParams.get("q")?.trim().slice(0, 500) ?? "");
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [pendingQuestion, setPendingQuestion] = useState<string | null>(null);
  const [pendingExchange, setPendingExchange] = useState<ChatMessage[] | null>(null);
  const [cloudSyncPending, setCloudSyncPending] = useState(false);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [research, setResearch] = useState(false);
  const [sourceUrl, setSourceUrl] = useState("");
  const [searchSuggestionsByMessage, setSearchSuggestionsByMessage] = useState<Record<string, string>>({});
  const pendingOptionsRef = useRef<FollowUpOptions | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const lastAnswerRef = useRef<HTMLElement | null>(null);
  const questionRef = useRef<HTMLTextAreaElement | null>(null);
  const isChatDisabled = errorCode === "feature_disabled";

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!id) return;
    const storageKey = accountStorageKey(LOOKUPS_STORAGE_KEY);
    const refreshLocalScan = (event: StorageEvent) => {
      if (event.key !== storageKey || !isMountedRef.current || !isAccountScopeCurrent(accountScopeRef.current)) return;
      const current = getLookup(id);
      if (!current) {
        setLookup(null);
        setLookupLoadState("not_found");
        return;
      }
      try {
        setLookup(cloudEvidenceRef.current ? mergeChatPhotoReferences(current, cloudEvidenceRef.current.lookup) : current);
      } catch {
        setLookup(current);
      }
    };
    window.addEventListener("storage", refreshLocalScan);
    return () => window.removeEventListener("storage", refreshLocalScan);
  }, [id]);

  function isCurrentConversation() {
    return isMountedRef.current && isAccountScopeCurrent(accountScopeRef.current);
  }

  useEffect(() => {
    if (!cloudSyncEnabled || !id || (initialLookup && !hasCloudPhotos(initialLookup))) return;
    let active = true;
    const isCurrentLoad = () => active && isMountedRef.current && isAccountScopeCurrent(accountScopeRef.current);
    const timeout = window.setTimeout(() => {
      if (!isCurrentLoad()) return;
      active = false;
      setLookupLoadError("Loading the saved scan timed out. Check your connection and try again.");
      setLookupLoadState("error");
    }, 15_000);
    void readCloudLookup(id).then((result) => {
      if (!isCurrentLoad()) return;
      window.clearTimeout(timeout);
      if (!result.ok) {
        setLookupLoadError(result.message);
        setLookupLoadState("error");
        return;
      }
      if (!result.value || result.value.id !== id) {
        setLookupLoadState("not_found");
        return;
      }
      // Re-read after the request: a different tab may have edited or deleted
      // the local record. Refresh only references, never replace those edits.
      const current = getLookup(id);
      if (initialLookup && !current) {
        setLookupLoadState("not_found");
        return;
      }
      const saved = current ? { ok: true as const, value: current } : saveExistingLookup(result.value);
      if (!isCurrentLoad()) return;
      if (!saved.ok) {
        setLookupLoadError(`This cloud scan could not be prepared for chat. ${saved.message}`);
        setLookupLoadState("error");
        return;
      }
      const refreshed = mergeChatPhotoReferences(saved.value, result.value);
      cloudEvidenceRef.current = { lookup: result.value, refreshedAt: Date.now() };
      setOpenedTarget(previous => previous === undefined ? markingTarget(refreshed) : previous);
      setLookup(refreshed);
      setLookupLoadState("ready");
    }).catch((loadError: unknown) => {
      if (!isCurrentLoad()) return;
      window.clearTimeout(timeout);
      setLookupLoadError(loadError instanceof AIServiceError ? loadError.message : "The saved scan could not be loaded. Check your connection and try again.");
      setLookupLoadState("error");
    });
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [id, initialLookup, lookupLoadRetry, cloudSyncEnabled]);

  useEffect(() => {
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const answer = isSending ? null : lastAnswerRef.current;
    (answer ?? messagesEndRef.current)?.scrollIntoView?.({
      behavior: reducedMotion ? "auto" : "smooth", block: answer ? "start" : "end",
    });
  }, [lookup?.chatHistory.length, isSending]);

  useEffect(() => {
    if (lookupLoadState === "ready" && selectedDraft) {
      questionRef.current?.focus();
    }
  }, [lookupLoadState, selectedDraft]);

  function clearDraftLink() {
    if (!searchParams.has("q")) return;
    const next = new URLSearchParams(searchParams);
    next.delete("q");
    setSearchParams(next, { replace: true, preventScrollReset: true });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isCurrentConversation() || !lookup || !lookup.result || isSending || isCloudSyncing || isChatDisabled || pendingExchange) {
      return;
    }

    const trimmedQuestion = question.trim().slice(0, 500);
    if (!trimmedQuestion) {
      setError("Ask a question first.");
      setErrorCode("invalid_input");
      return;
    }

    await sendQuestion(trimmedQuestion, true, {
      research: !selectedDraft && research,
      sourceUrls: !selectedDraft && research && sourceUrl.trim() ? [sourceUrl.trim()] : [],
      ...(comparing || trimmedQuestion === COMPARE_QUESTION ? { compareSelection: comparing } : {}),
    });
  }

  async function handleRetryLastQuestion() {
    if (pendingExchange || isCloudSyncing) return;
    const lastUserMessage = lookup ? getLastUnansweredUserMessage(lookup) : null;
    const retryQuestion = pendingQuestion ?? lastUserMessage?.content;
    if (!retryQuestion || isSending) {
      return;
    }

    await sendQuestion(retryQuestion, Boolean(pendingQuestion), pendingOptionsRef.current ?? undefined);
  }

  async function sendQuestion(trimmedQuestion: string, shouldSaveUserMessage: boolean, options?: FollowUpOptions) {
    if (readingMarking && (!asksForMarking(trimmedQuestion) || options?.research)) return;
    if (!isCurrentConversation() || !lookup || !lookup.result || isSending || isCloudSyncing || isChatDisabled || pendingExchange) {
      return;
    }

    setError(null);
    setErrorCode(null);
    setIsSending(true);
    pendingOptionsRef.current = options ?? { research: false, sourceUrls: [] };

    // Keep new questions in memory until an answer is available. A disabled or
    // failed request must not leave an unanswered question in durable history.
    if (shouldSaveUserMessage) setPendingQuestion(trimmedQuestion);

    try {
      const currentAtSend = getLookup(lookup.id);
      if (!currentAtSend?.result) throw new AIServiceError("invalid_input", "This saved scan changed or was removed. Reopen saved scans.");
      if (!sameTarget(lookup, currentAtSend)) throw new AIServiceError("invalid_input", AREA_CHANGED);
      let requestLookup = currentAtSend;
      if (hasCloudPhotos(currentAtSend)) {
        let refreshed = cloudEvidenceRef.current;
        if (!refreshed || Date.now() - refreshed.refreshedAt >= CLOUD_PHOTO_REFRESH_MS) {
          const cloud = await readCloudLookup(lookup.id);
          if (!isCurrentConversation()) return;
          if (!cloud.ok || !cloud.value || cloud.value.id !== lookup.id) {
            throw new AIServiceError("invalid_input", cloud.ok ? "The saved scan could not be found. Reopen saved scans." : cloud.message);
          }
          refreshed = { lookup: cloud.value, refreshedAt: Date.now() };
        }
        const current = getLookup(lookup.id);
        if (!current) throw new AIServiceError("invalid_input", "This saved scan was removed. Reopen saved scans.");
        if (!sameTarget(lookup, current)) throw new AIServiceError("invalid_input", AREA_CHANGED);
        requestLookup = mergeChatPhotoReferences(current, refreshed.lookup);
        cloudEvidenceRef.current = refreshed;
        setLookup(requestLookup);
      }
      const answer: Awaited<ReturnType<typeof sendFollowUpDetails>> = options?.research || options?.compareSelection !== undefined
        ? await sendFollowUpDetails(requestLookup, trimmedQuestion, options)
        : { message: await sendFollowUp(requestLookup, trimmedQuestion) };
      if (!isCurrentConversation()) return;
      const currentAfterReply = getLookup(lookup.id);
      if (!currentAfterReply?.result) throw new AIServiceError("invalid_input", "This saved scan changed or was removed. Reopen saved scans.");
      if (!sameTarget(requestLookup, currentAfterReply)) throw new AIServiceError("invalid_input", AREA_CHANGED);
      const safetyCritical = withSafeGuidance(currentAfterReply.result).isSafetyCritical;
      setLookup(cloudEvidenceRef.current
        ? mergeChatPhotoReferences(currentAfterReply, cloudEvidenceRef.current.lookup)
        : currentAfterReply);
      const userMessage = shouldSaveUserMessage ? createChatMessage("user", trimmedQuestion) : null;
      const assistantMessage = {
        ...createChatMessage("assistant", safetyCritical ? safeChatContent(answer.message) : answer.message),
        ...(!safetyCritical && answer.sources?.length ? { sources: answer.sources } : {}),
      };
      if (!safetyCritical && answer.searchSuggestions) {
        setSearchSuggestionsByMessage((current) => ({ ...current, [assistantMessage.id]: answer.searchSuggestions! }));
      }
      // Reuse these IDs on every persistence retry, including partial writes.
      const messages = [
        ...(userMessage ? [userMessage] : []),
        assistantMessage,
      ];
      setPendingExchange(messages);
      setPendingQuestion(null);
      persistExchange(messages);
    } catch (chatError) {
      if (!isCurrentConversation()) return;
      setError(getAIErrorMessage(chatError));
      setErrorCode(chatError instanceof AIServiceError ? chatError.code : null);
    } finally {
      if (isCurrentConversation()) setIsSending(false);
    }
  }

  function persistExchange(messages: ChatMessage[]) {
    if (!isCurrentConversation() || !lookup || isChatDisabled || isCloudSyncing) return;
    const current = getLookup(lookup.id);
    if (!current?.result || !sameTarget(lookup, current)) {
      setError(current?.result ? AREA_CHANGED : "This saved scan changed or was removed. Reopen saved scans.");
      setErrorCode("storage");
      return;
    }
    const safeMessages = withSafeGuidance(current.result).isSafetyCritical
      ? messages.map((message) => message.role === "assistant"
        ? { ...message, content: safeChatContent(message.content), sources: undefined }
        : message)
      : messages;
    if (safeMessages !== messages) setPendingExchange(safeMessages);
    const savedConversation = appendChatMessages(lookup.id, safeMessages);
    if (!isCurrentConversation()) return;
    if (!savedConversation.ok || !savedConversation.value) {
      setError(savedConversation.ok ? "This saved scan was not found." : savedConversation.message);
      setErrorCode("storage");
      return;
    }
    // Signed URLs are transient view state. The durable chat append retains
    // device edits, so reapply the complete refreshed evidence to the view.
    try {
      setLookup(cloudEvidenceRef.current
        ? mergeChatPhotoReferences(savedConversation.value, cloudEvidenceRef.current.lookup)
        : savedConversation.value);
    } catch (photoError) {
      setError(getAIErrorMessage(photoError));
      setErrorCode("invalid_input");
      return;
    }
    setPendingExchange(null);
    setError(null);
    setErrorCode(null);
    setQuestion("");
    clearDraftLink();
    pendingOptionsRef.current = null;
    void syncConversation(savedConversation.value);
  }

  async function syncConversation(savedLookup: Lookup) {
    if (!cloudSyncEnabled || !isCurrentConversation() || isCloudSyncing) return;
    setIsCloudSyncing(true);
    try {
      const result = await syncLookupChatToCloud(savedLookup);
      if (!isCurrentConversation()) return;
      setCloudSyncPending(!result.ok);
      if (result.ok) {
        setError((current) => errorCode === "cloud_sync" ? null : current);
        setErrorCode((current) => current === "cloud_sync" ? null : current);
      } else {
        setError(result.message);
        setErrorCode("cloud_sync");
      }
    } catch {
      if (!isCurrentConversation()) return;
      setCloudSyncPending(true);
      setError("Cloud save was interrupted. Your conversation is saved on this device.");
      setErrorCode("cloud_sync");
    } finally {
      if (isCurrentConversation()) setIsCloudSyncing(false);
    }
  }

  async function handleRetryCloudSync() {
    if (!isCurrentConversation() || !lookup || !cloudSyncPending || isSending || isCloudSyncing) return;
    const currentLookup = getLookup(lookup.id);
    if (!currentLookup) {
      setError("This saved scan was not found.");
      setErrorCode("storage");
      return;
    }
    await syncConversation(currentLookup);
  }

  function draftEvidenceQuestion(nextQuestion: string) {
    setQuestion(nextQuestion.slice(0, 500));
    window.requestAnimationFrame(() => {
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      questionRef.current?.focus();
      questionRef.current?.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "nearest" });
    });
  }

  if (lookupLoadState === "loading" || lookupLoadState === "error") {
    return (
      <main className="grid min-h-dvh place-items-center bg-[var(--ds-page)] px-5 text-center text-[var(--ds-fg-1)]">
        <section className="w-full max-w-sm rounded-[24px] border border-[var(--ds-border)] bg-[var(--ds-elevated)] p-6 shadow-sm" role={lookupLoadState === "error" ? "alert" : "status"}>
          <h1 className="text-2xl font-extrabold tracking-tight">{lookupLoadState === "error" ? "Could not load scan" : "Loading saved scan"}</h1>
          <p className="mt-3 text-sm leading-6 text-[var(--ds-fg-3)]">{lookupLoadState === "error" ? lookupLoadError : "Checking this device and your cloud history…"}</p>
          {lookupLoadState === "error" && cloudSyncEnabled ? <Button className="mt-5 w-full" type="button" onClick={() => {
            if (!isCurrentConversation()) return;
            setLookupLoadError(null);
            setLookupLoadState("loading");
            setLookupLoadRetry((value) => value + 1);
          }}>Retry loading scan</Button> : null}
          <Link className="mt-4 block text-sm font-bold underline" to="/history">Saved scans</Link>
        </section>
      </main>
    );
  }

  if (!lookup || lookupLoadState === "not_found") {
    return (
      <main className="grid min-h-dvh place-items-center bg-[var(--ds-page)] px-5 text-center text-[var(--ds-fg-1)]">
        <section className="w-full max-w-sm rounded-[24px] border border-[var(--ds-border)] bg-[var(--ds-elevated)] p-6 shadow-sm">
          <p className="text-sm font-bold text-[#a7cbd4]">Scan not found</p>
          <h1 className="mt-2 text-2xl font-extrabold tracking-tight">Open a saved scan first</h1>
          <p className="mt-3 text-sm leading-6 text-[var(--ds-fg-3)]">This exact saved scan is not available for the current account.</p>
          <Link className="mt-5 block rounded-full bg-[var(--ds-accent)] px-5 py-3 text-sm font-bold text-white" to="/history">
            Saved scans
          </Link>
        </section>
      </main>
    );
  }

  const showSafetyWarning = Boolean(lookup.result && withSafeGuidance(lookup.result).isSafetyCritical);
  const changedArea = openedTarget !== undefined && openedTarget !== markingTarget(lookup);
  if (changedArea || (readingMarking && (!lookup.selectedPart || showSafetyWarning)) || (comparing && !canCompareSelection(lookup))) {
    return <main className="grid min-h-dvh place-items-center bg-[var(--ds-page)] px-5 text-[var(--ds-fg-1)]">
      <section role="alert" className="max-w-sm rounded-2xl border border-[var(--ds-border)] p-6">
        <p>{showSafetyWarning ? PROFESSIONAL_SAFETY_ACTION : AREA_CHANGED}</p>
        <Link className="mt-3 inline-flex min-h-11 items-center font-bold underline" to={`/result/${lookup.id}`}>Reopen scan</Link>
      </section>
    </main>;
  }
  const canChat = Boolean(lookup.result);
  const outsideMarking = readingMarking && Boolean(question.trim()) && !asksForMarking(question.trim());
  const errorDetails = error ? errorCode === "cloud_sync" ? {
    category: "storage" as const,
    description: "The conversation is saved on this device. Retry cloud save to make it available on your other signed-in devices.",
    retryLabel: "Retry cloud save",
    title: "Conversation needs cloud sync",
  } : getAIErrorDetails(errorCode) : null;
  const lastUnansweredUserMessage = selectedDraft ? null : getLastUnansweredUserMessage(lookup);
  const canRetryLastQuestion = Boolean(error && !["feature_disabled", "rate_limited", "response_blocked", "too_many_photos"].includes(errorCode ?? "") && !pendingExchange && (pendingQuestion || lastUnansweredUserMessage) && canChat && !isSending);
  const visibleMessages = [...lookup.chatHistory, ...(pendingExchange ?? []).filter((message) => !lookup.chatHistory.some((saved) => saved.id === message.id))];

  const changed = answerPredatesSelection(lookup);
  const partName = changed ? "" : lookup.result?.partName ?? "";
  const videoQuery = [lookup.vehicleContext?.year, lookup.vehicleContext?.make, lookup.vehicleContext?.model, partName].filter(Boolean).join(" ");
  const learningVideo = [
    { matches: /\balternator\b/i, title: "How an Alternator Works", publisher: "RealPars", url: "https://www.youtube.com/watch?v=QXlOSRjJT8g" },
    { matches: /\b(spark plugs?|ignition coils?)\b/i, title: "The Ignition System Overview", publisher: "NGK Spark Plugs USA", url: "https://www.youtube.com/watch?v=RqMJsB8QWKo" },
  ].find((video) => video.matches.test(partName));
  const inputDisabled = !canChat || isSending || isCloudSyncing || isChatDisabled || Boolean(pendingExchange);

  return (
    <main className="ds-chat-page ds-workbench ds-chat-workspace text-[var(--ds-fg-1)]">
      <div className="ds-chat-shell">
        <header className="ds-chat-header">
          <div>
            <BrandLockup variant="mark" />
            <div className="ds-chat-heading">
              <p className="ds-eyebrow">{changed ? "Updated area" : partName || "Saved scan"}</p>
              <h1 className="text-2xl font-bold tracking-tight">Ask DeepSpec</h1>
            </div>
          </div>
          <nav className="flex items-center gap-3" aria-label="Scan navigation">
            <Link to="/history?view=chats" className="ds-chat-saved-link">Chats</Link>
            <Link to={`/result/${lookup.id}`} className="ds-workbench-back">Back</Link>
          </nav>
        </header>

        <div className="ds-chat-columns">
          {selectedDraft && lookup.selectedPart ? (
            <aside className="ds-evidence-panel ds-marking-panel" aria-label={comparing ? "Area to compare" : "Area to read"}>
              <SelectedPartPicture preview source={lookup.photos?.[0]?.imageBase64 ?? lookup.frame.imageBase64}
                object={{ name: comparing ? partName : "Marking", category: "unknown", primary: true, focusMode: "crop", isolatedImageBase64: "",
                  focusBox: { ...lookup.selectedPart.rectangle, confidence: 0 } }} />
            </aside>
          ) : <ScanEvidencePanel lookup={lookup} onDraftQuestion={draftEvidenceQuestion} />}

          <section className="ds-chat-conversation" aria-label="Full scan conversation">
            {!cloudSyncEnabled ? <p role="status" className="shrink-0 border-b border-[var(--ds-border)] px-3 py-2 text-xs leading-5 text-[var(--ds-fg-3)]">Cloud sync is off. Chats stay on this device.</p> : null}
            {showSafetyWarning ? (
              <section className="ds-chat-safety rounded-2xl border border-[var(--ds-warn-line)] bg-[var(--ds-warn-soft)] p-3">
                <p className="text-sm font-extrabold text-[var(--ds-warn-ink)]">Safety check needed</p>
                <p className="mt-1 text-sm leading-6 text-[var(--ds-fg-2)]">{PROFESSIONAL_SAFETY_ACTION}</p>
              </section>
            ) : null}

            <div className="ds-chat-log" role="log" aria-label="Conversation" aria-live="polite">
              {visibleMessages.length > 0 ? (
                visibleMessages.map((message, index) => (
                  <article
                    key={message.id}
                    ref={index === visibleMessages.length - 1 && message.role === "assistant" ? lastAnswerRef : undefined}
                    className={message.role === "user" ? "ds-chat-message ds-chat-message-user ml-auto" : "ds-chat-message ds-chat-message-assistant mr-auto"}
                  >
                    <p className="mb-1 text-xs font-bold opacity-80">{message.role === "user" ? "You" : "DeepSpec"}
                      {lookup.selectedPart?.correctedAt && Date.parse(message.timestamp) <= Date.parse(lookup.selectedPart.correctedAt) ? " · Earlier selection" : null}
                    </p>
                    <ChatMessageContent content={showSafetyWarning && message.role === "assistant" ? safeChatContent(message.content) : message.content} markdown={message.role === "assistant"} />
                    {!showSafetyWarning && message.role === "assistant" && message.sources?.length ? <ScanSources sources={message.sources} title="Sources used for this answer" /> : null}
                    {!showSafetyWarning && searchSuggestionsByMessage[message.id] ? (
                      <iframe
                        title="Google Search suggestions"
                        className="ds-chat-search-suggestions"
                        srcDoc={searchSuggestionsByMessage[message.id]}
                        sandbox="allow-popups allow-popups-to-escape-sandbox"
                        referrerPolicy="no-referrer"
                      />
                    ) : null}
                  </article>
                ))
              ) : selectedDraft ? (
                <div className="ds-chat-empty">
                  <div>
                    <p className="text-base font-bold">{comparing ? "Compare this area" : "Check this crop"}</p>
                    <p className="mt-2 text-sm leading-6 text-[var(--ds-fg-3)]">{comparing
                      ? "DeepSpec will use this detail and its original photo. No other photos will be sent."
                      : "The model reads only this area. Send when ready."}</p>
                  </div>
                </div>
              ) : (
                <div className="ds-chat-empty">
                  <div>
                    <p className="text-base font-bold">No questions yet</p>
                    <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[var(--ds-fg-3)]">Ask about a visible problem, a marking, or the next check. Your saved photo stays with the conversation.</p>
                  </div>
                </div>
              )}
              {isSending ? (
                <article className="ds-chat-message ds-chat-message-assistant mr-auto text-[var(--ds-fg-3)]">
                  {pendingOptionsRef.current?.research ? "Researching your question…" : "Looking at your scan…"}
                </article>
              ) : null}
              <div ref={messagesEndRef} aria-hidden="true" />
            </div>

            {error && errorDetails ? (
              <section className="ds-chat-error rounded-2xl border border-[var(--ds-danger-line)] bg-[var(--ds-danger-soft)] p-3">
                <p className="text-sm font-extrabold text-[var(--ds-danger-ink)]">{errorDetails.title}</p>
                <p className="mt-1 text-sm leading-6 text-[var(--ds-fg-2)]">{error}</p>
                {errorDetails.category === "provider_unavailable" ? (
                  <p className="mt-1 text-xs font-semibold leading-5 text-[var(--ds-fg-3)]">{errorDetails.description}</p>
                ) : null}
                {canRetryLastQuestion ? <Button className="mt-3" type="button" disabled={isCloudSyncing} onClick={handleRetryLastQuestion}>Retry last question</Button> : null}
                {pendingExchange ? (
                  <>
                    <p className="mt-2 text-sm leading-6 text-[var(--ds-fg-2)]">Your answer is kept on this page. Retry saving before leaving or reloading.</p>
                    <Button className="mt-3" type="button" disabled={isSending || isCloudSyncing} onClick={() => persistExchange(pendingExchange)}>Retry saving answer</Button>
                  </>
                ) : null}
                {cloudSyncPending ? (
                  <Button className="mt-3" type="button" disabled={isSending || isCloudSyncing} onClick={handleRetryCloudSync}>
                    {isCloudSyncing ? "Saving to cloud…" : "Retry cloud save"}
                  </Button>
                ) : null}
              </section>
            ) : null}

            <form className="ds-chat-composer" onSubmit={handleSubmit}>
              <label className="block">
                <span className="sr-only">Ask a follow-up question</span>
                <textarea
                  className="ds-chat-input"
                  disabled={inputDisabled}
                  maxLength={500}
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder="Ask about this photo, a problem, or a reference…"
                  ref={questionRef}
                  value={question}
                />
              </label>
              {outsideMarking ? <p role="status" className="mt-1 text-sm">Ask for visible text or a rating. For other questions, use full chat.</p> : null}
              <div className="ds-chat-compose-actions">
                {selectedDraft ? <button type="button" className="mr-auto min-h-11 text-sm font-bold underline"
                  onClick={clearDraftLink} disabled={inputDisabled}>Use full chat</button> : <label className="ds-chat-research-toggle">
                  <input type="checkbox" checked={research} onChange={(event) => setResearch(event.target.checked)} disabled={isSending} />
                  Research web and video sources
                </label>}
                <span className="ds-chat-counter">{question.length}/500</span>
                <Button disabled={inputDisabled || !question.trim() || outsideMarking} type="submit">Send</Button>
              </div>
              {!selectedDraft && research ? (
                <div>
                  {learningVideo ? (
                    <a className="block py-2 text-sm font-bold underline" href={learningVideo.url} target="_blank" rel="noopener noreferrer">
                      Background video · {learningVideo.title} ({learningVideo.publisher})
                    </a>
                  ) : null}
                  <a className="inline-block py-2 text-sm font-bold underline" href={`https://www.youtube.com/results?search_query=${encodeURIComponent(videoQuery)}`} target="_blank" rel="noopener noreferrer">Search YouTube for this part</a>
                  <label className="ds-chat-reference-label">
                    Reference URL (optional)
                    <input
                      className="ds-chat-reference-input"
                      type="url"
                      maxLength={2048}
                      disabled={inputDisabled}
                      value={sourceUrl}
                      onChange={(event) => setSourceUrl(event.target.value)}
                      placeholder="Paste a YouTube video or reference link"
                    />
                  </label>
                </div>
              ) : null}
            </form>
          </section>
        </div>
      </div>
    </main>
  );
}

function cloudPhotoReferences(lookup: Lookup) {
  // Follow-up requests send the group, or its single original frame. Cutouts
  // are neither sent to the model nor rendered by the chat evidence panel.
  const originals = lookup.photos?.length
    ? lookup.photos.map((photo) => [`photo:${photo.id}`, photo.imageBase64])
    : [["frame", lookup.frame.imageBase64]];
  return new Map(originals.filter((entry) => /^https?:\/\//i.test(entry[1])).map(([key, value]) => [key, value] as const));
}

function hasCloudPhotos(lookup: Lookup) {
  return cloudPhotoReferences(lookup).size > 0;
}

function mergeChatPhotoReferences(local: Lookup, remote: Lookup): Lookup {
  const unavailable = () => new AIServiceError("invalid_input", "Saved photo evidence changed or is incomplete. Reopen saved scans before continuing; no partial photo group was loaded.");
  if (local.id !== remote.id || local.frame.capturedAt !== remote.frame.capturedAt) throw unavailable();
  // A subset or a different photo must never silently replace a reviewed group.
  if (local.photos?.some((photo) => /^https?:\/\//i.test(photo.imageBase64))
    && (local.photos.length !== remote.photos?.length || local.photos.some((photo) =>
      !remote.photos?.some((candidate) => candidate.id === photo.id && candidate.capturedAt === photo.capturedAt)))) throw unavailable();

  const merged = mergeCloudLookup(local, remote);
  const refreshed = cloudPhotoReferences(merged);
  const authorized = new Set(cloudPhotoReferences(remote).values());
  for (const [key, source] of cloudPhotoReferences(local)) {
    const replacement = refreshed.get(key);
    if (!replacement || !authorized.has(replacement)) throw unavailable();
    try {
      const originalUrl = new URL(source);
      const refreshedUrl = new URL(replacement);
      if (originalUrl.origin !== refreshedUrl.origin || originalUrl.pathname !== refreshedUrl.pathname) throw unavailable();
    } catch {
      throw unavailable();
    }
  }
  return merged;
}

const AREA_CHANGED = "The selected area changed. Reopen the scan before asking about the new area.";

function sameTarget(a: Lookup, b: Lookup) {
  return JSON.stringify(a.selectedPart) === JSON.stringify(b.selectedPart) && markingTarget(a) === markingTarget(b);
}

function getLastUnansweredUserMessage(lookup: Lookup) {
  const lastMessage = currentSelectionChat(lookup).at(-1);
  return lastMessage?.role === "user" ? lastMessage : null;
}
