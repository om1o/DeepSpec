import { ClipboardEvent, FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BrandLockup } from "../components/BrandLockup";
import {
  getVerifiedAuthUser,
  hasPendingSignOut,
  isGitHubAuthEnabled,
  isGoogleAuthEnabled,
  normalizePostAuthRedirectPath,
  isSupabaseAuthConfigured,
  sendEmailSignInLink,
  signInAsGuest,
  signInWithGitHub,
  signInWithGoogle,
  signInWithPassword,
  signOut,
  signUpWithPassword,
  subscribeToPendingSignOut,
  verifyEmailCode,
} from "../services/auth";

type AuthStep = "email" | "sent" | "code";
type AuthMode = "link" | "password";
type PasswordMode = "signin" | "signup";
const CODE_LENGTH = 6;
const RESEND_COOLDOWN_SECONDS = 30;
const SIGNUP_CONFIRMATION_NOTICE = "Check your inbox for a confirmation link, then sign in. If you already have an account, use your existing password or an email sign-in link.";

function formatAuthError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  // Supabase returns a verbose policy dump for weak passwords — replace it.
  if (/Password should contain/i.test(message) || /weak password/i.test(message)) {
    return "Password needs 8+ characters with an uppercase, a lowercase, a number, and a symbol.";
  }
  return message || "Sign-in didn't go through. Try again.";
}

export default function Auth() {
  const location = useLocation();
  const navigate = useNavigate();
  const supabaseConfigured = isSupabaseAuthConfigured();
  const googleAuthEnabled = isGoogleAuthEnabled();
  const githubAuthEnabled = isGitHubAuthEnabled();
  const oauthEnabled = googleAuthEnabled || githubAuthEnabled;
  const canSubmit = supabaseConfigured;
  const [authMode, setAuthMode] = useState<AuthMode>("password");
  const passwordMode: PasswordMode = new URLSearchParams(location.search).get("mode") === "signup" ? "signup" : "signin";
  const [step, setStep] = useState<AuthStep>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(() => location.state?.signupConfirmation === true ? SIGNUP_CONFIRMATION_NOTICE : null);
  const [formLocationKey, setFormLocationKey] = useState(location.key);
  const pendingSignOut = useSyncExternalStore(subscribeToPendingSignOut, hasPendingSignOut);
  const visibleNotice = pendingSignOut
    ? "Private screens are locked. Sign-out has not been confirmed. Retry signing out, or sign in again explicitly."
    : notice;
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isGitHubLoading, setIsGitHubLoading] = useState(false);
  const [isGuestLoading, setIsGuestLoading] = useState(false);
  const isBusy = isSubmitting || isGoogleLoading || isGitHubLoading || isGuestLoading;
  const requestPending = useRef(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const codeInputRef = useRef<HTMLInputElement | null>(null);
  const autoSubmittedCodeRef = useRef<string | null>(null);
  const postAuthPath = useMemo(() => {
    const fromState = typeof location.state?.from === "string" ? location.state.from : null;
    const fromQuery = new URLSearchParams(location.search).get("next");
    return normalizePostAuthRedirectPath(fromState ?? fromQuery);
  }, [location.search, location.state]);
  const confirmationSent = location.state?.signupConfirmation === true;

  function accountModePath(mode: PasswordMode) {
    const params = new URLSearchParams({ next: postAuthPath });
    if (mode === "signup") params.set("mode", "signup");
    return `/auth?${params.toString()}`;
  }

  // Reset before the new route renders, including browser back/forward. Keep
  // the email, but never carry a password or an error into the other form.
  if (formLocationKey !== location.key) {
    setFormLocationKey(location.key);
    setAuthMode("password");
    setPassword("");
    setStep("email");
    setCode("");
    setError(null);
    setNotice(confirmationSent ? SIGNUP_CONFIRMATION_NOTICE : null);
  }

  const finishVerifiedLogin = useCallback(async () => {
    // Older device records can be behind cloud edits. Retry them explicitly from
    // Saved scans until server revision checks make automatic replay safe.
    navigate(postAuthPath, { replace: true });
  }, [navigate, postAuthPath]);

  useEffect(() => {
    let isMounted = true;

    getVerifiedAuthUser()
      .then((user) => {
        if (isMounted && user) {
          void finishVerifiedLogin();
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (isMounted) {
          setIsCheckingSession(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [finishVerifiedLogin]);

  useEffect(() => {
    if (step === "code") {
      codeInputRef.current?.focus();
    }
  }, [step]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((previous) => Math.max(0, previous - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const verifyCurrentCode = useCallback(async () => {
    if (requestPending.current || !supabaseConfigured) return;
    requestPending.current = true;
    setError(null);
    setNotice(null);
    setIsSubmitting(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      await verifyEmailCode(normalizedEmail, code.trim());
      await finishVerifiedLogin();
    } catch (authError) {
      setError(formatAuthError(authError));
    } finally {
      requestPending.current = false;
      setIsSubmitting(false);
    }
  }, [code, email, finishVerifiedLogin, supabaseConfigured]);

  useEffect(() => {
    if (step !== "code" || !supabaseConfigured || isSubmitting) return;
    if (code.length !== CODE_LENGTH) {
      if (code.length < CODE_LENGTH) autoSubmittedCodeRef.current = null;
      return;
    }
    if (autoSubmittedCodeRef.current === code) return;
    autoSubmittedCodeRef.current = code;
    void verifyCurrentCode();
  }, [code, isSubmitting, step, supabaseConfigured, verifyCurrentCode]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (requestPending.current) return;
    setError(null);
    setNotice(null);

    if (!supabaseConfigured) {
      setError("Supabase auth is not configured for this build.");
      return;
    }

    if (authMode === "password") {
      requestPending.current = true;
      setIsSubmitting(true);
      try {
        const normalizedEmail = email.trim().toLowerCase();
        const user = passwordMode === "signup"
            ? await signUpWithPassword(normalizedEmail, password, postAuthPath)
            : await signInWithPassword(normalizedEmail, password);
        if (user) {
          await finishVerifiedLogin();
          return;
        }
        if (passwordMode === "signup") {
          setPassword("");
          navigate(accountModePath("signin"), {
            replace: true,
            state: { from: postAuthPath, signupConfirmation: true },
          });
        }
      } catch (authError) {
        setError(formatAuthError(authError));
      } finally {
        requestPending.current = false;
        setIsSubmitting(false);
      }
      return;
    }

    if (step === "code") {
      await verifyCurrentCode();
      return;
    }

    requestPending.current = true;
    setIsSubmitting(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const delivery = await sendEmailSignInLink(normalizedEmail, postAuthPath);
      if (delivery.delivery === "code") {
        setStep("code");
        setNotice(`Code sent to ${normalizedEmail}. Enter the 6 digits below.`);
      } else {
        setStep("sent");
        setNotice(`Sign-in link sent to ${normalizedEmail}. Open it to finish.`);
      }
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
    } catch (authError) {
      setError(formatAuthError(authError));
    } finally {
      requestPending.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleGuestSignIn() {
    if (requestPending.current) return;
    requestPending.current = true;
    setIsGuestLoading(true);
    setError(null);
    setNotice(null);
    try {
      await signInAsGuest();
      await finishVerifiedLogin();
    } catch (authError) {
      setError(formatAuthError(authError));
    } finally {
      requestPending.current = false;
      setIsGuestLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    if (requestPending.current) return;
    requestPending.current = true;
    setError(null);
    setNotice(null);
    setIsGoogleLoading(true);

    try {
      await signInWithGoogle(postAuthPath);
    } catch (authError) {
      requestPending.current = false;
      setError(formatAuthError(authError));
      setIsGoogleLoading(false);
    }
  }

  async function retrySignOut() {
    if (requestPending.current) return;
    requestPending.current = true;
    setIsSubmitting(true);
    setError(null);
    try {
      await signOut();
      setNotice("Signed out. You can sign in again when ready.");
    } catch {
      setNotice("Private screens remain locked. Sign-out could not be confirmed; check your connection and retry.");
    } finally {
      requestPending.current = false;
      setIsSubmitting(false);
    }
  }

  async function handleGitHubSignIn() {
    if (requestPending.current) return;
    requestPending.current = true;
    setError(null);
    setNotice(null);
    setIsGitHubLoading(true);

    try {
      await signInWithGitHub(postAuthPath);
    } catch (authError) {
      requestPending.current = false;
      setError(formatAuthError(authError));
      setIsGitHubLoading(false);
    }
  }

  async function handleResendLink() {
    if (resendCooldown > 0 || requestPending.current) return;
    requestPending.current = true;
    setError(null);
    setNotice(null);
    setIsSubmitting(true);

    try {
      const normalizedEmail = email.trim().toLowerCase();
      const delivery = await sendEmailSignInLink(normalizedEmail, postAuthPath);
      if (delivery.delivery === "code") {
        setStep("code");
        setNotice(`New code sent to ${normalizedEmail}.`);
      } else {
        setStep("sent");
        setNotice(`New sign-in link sent to ${normalizedEmail}.`);
      }
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setCode("");
      autoSubmittedCodeRef.current = null;
    } catch (authError) {
      setError(formatAuthError(authError));
    } finally {
      requestPending.current = false;
      setIsSubmitting(false);
    }
  }

  function handleCodePaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData("text");
    const digits = pasted.replace(/\D/g, "").slice(0, CODE_LENGTH);
    if (!digits) return;
    event.preventDefault();
    setCode(digits);
  }

  function handleUseDifferentEmail() {
    setStep("email");
    setCode("");
    setError(null);
    setNotice(null);
    autoSubmittedCodeRef.current = null;
  }

  function handleShowCodeEntry() {
    setStep("code");
    setCode("");
    setError(null);
    setNotice("Enter the 6 digits from your email.");
    autoSubmittedCodeRef.current = null;
  }

  function switchAuthMode(mode: AuthMode) {
    setAuthMode(mode);
    setStep("email");
    setCode("");
    setError(null);
    setNotice(null);
    setPassword("");
    autoSubmittedCodeRef.current = null;
  }

  function handleAuthModeKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const nextMode: AuthMode = event.key === "ArrowLeft" || event.key === "Home" ? "link" : "password";
    switchAuthMode(nextMode);
    document.getElementById(`auth-${nextMode}-tab`)?.focus();
  }

  if (isCheckingSession) {
    return (
      <main className="ds-auth-page flex min-h-dvh items-center justify-center px-4 text-center text-sm font-medium text-[var(--ds-fg-3)]">
        <div className="ds-auth-session-check" aria-live="polite">
          <BrandLockup size="md" />
          <span>Checking session...</span>
        </div>
      </main>
    );
  }

  return (
    <main className="ds-auth-page flex min-h-dvh items-center justify-center px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-[max(12px,env(safe-area-inset-top))] text-white sm:py-4">
      <section className="ds-auth-layout w-full" style={{ minHeight: "auto", gap: "48px" }}>
        <div className="ds-auth-story" style={{ minHeight: "620px" }}>
          <img src="/brand/auth-workshop.webp" alt="Car parts arranged on a mechanic’s workbench" width="1254" height="1254" className="ds-auth-art" />
          <div
            aria-hidden="true"
            data-testid="auth-hero-scrim"
            className="pointer-events-none absolute inset-0 z-[1]"
            style={{
              background:
                "radial-gradient(ellipse 92% 58% at 24% 18%, rgba(7,15,24,0.90) 0%, rgba(11,21,32,0.56) 54%, rgba(11,21,32,0) 100%), linear-gradient(180deg, rgba(11,21,32,0.94) 0%, rgba(11,21,32,0.74) 38%, rgba(11,21,32,0.20) 68%, rgba(11,21,32,0.88) 100%)",
            }}
          />
          <div className="ds-auth-story-copy relative z-[2]" style={{ paddingTop: "32px" }}>
            <p className="ds-auth-eyebrow text-[#c7d9e8]">FROM CAMERA TO CONTEXT</p>
            <h2 className="text-white" style={{ textShadow: "0 2px 20px rgba(4,10,18,0.62)" }}>A closer look.<br />A clearer starting point.</h2>
            <p className="text-[#d6e4ef]" style={{ textShadow: "0 1px 12px rgba(4,10,18,0.55)" }}>Identify a part, keep the useful details, and bring a better question to the workshop.</p>
          </div>
          <p className="ds-auth-art-caption z-[2]">DeepSpec. From the car park to the workshop.</p>
        </div>

        <section className="ds-auth-card mx-auto flex w-full max-w-[480px] flex-col p-4 sm:px-7 sm:py-6">
          <div className="flex items-center justify-between gap-3">
            <BrandLockup size="md" />
            <span className={supabaseConfigured ? "ds-auth-workspace" : "ds-auth-unavailable"}>
              {supabaseConfigured ? "Account workspace" : "Sign-in unavailable"}
            </span>
          </div>

          <div className="mt-3 sm:mt-4">
            <h1 className="ds-auth-title !text-[25px] !leading-[1.12] sm:!text-[30px]">{passwordMode === "signup" ? "Create your DeepSpec account" : "Sign in to DeepSpec"}</h1>
            <p className="ds-auth-intro !mt-1.5 !text-[13px] !leading-[1.45] sm:!text-[14px]">{passwordMode === "signup" ? "Keep your scans, saved details, and conversations together." : "Open your scans, saved details, and conversations."}</p>
            <a className="ds-demo-entry !mt-1 !min-h-8 !py-1 !text-xs" href="/intro/index.html">Back to intro</a>
          </div>

          <div className="mt-4 space-y-2.5">
            {pendingSignOut ? <button type="button" disabled={isBusy} onClick={() => void retrySignOut()} className="h-11 w-full rounded-[10px] border border-white/20 px-4 text-sm font-bold">Retry sign out</button> : null}
            {googleAuthEnabled ? (
              <OAuthButton
                brand="G"
                disabled={isGoogleLoading || isGitHubLoading || isSubmitting}
                isLoading={isGoogleLoading}
                label="Continue with Google"
                loadingLabel="Opening Google..."
                onClick={handleGoogleSignIn}
              />
            ) : null}

            {githubAuthEnabled ? (
              <OAuthButton
                brand="GH"
                disabled={isGoogleLoading || isGitHubLoading || isSubmitting}
                isLoading={isGitHubLoading}
                label="Continue with GitHub"
                loadingLabel="Opening GitHub..."
                onClick={handleGitHubSignIn}
              />
            ) : null}

            {oauthEnabled ? (
              <div className="flex items-center py-1.5">
                <div className="h-px flex-1 bg-white/12" />
                <span className="mx-3 text-[11px] font-medium uppercase tracking-[0.14em] text-white/45">Or use email</span>
                <div className="h-px flex-1 bg-white/12" />
              </div>
            ) : null}

            <form className="space-y-3" onSubmit={handleSubmit}>
              <fieldset disabled={isBusy} className="space-y-3">
              {!supabaseConfigured ? (
                <div className="rounded-[8px] border border-amber-300/30 bg-amber-500/10 px-3.5 py-2.5 text-xs font-semibold leading-5 text-amber-100 sm:text-sm">
                  Supabase auth is not configured for this build.
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-white/10 p-1" role="tablist" aria-label="Sign in method">
                <button
                  id="auth-link-tab"
                  type="button"
                  role="tab"
                  aria-controls="auth-method-panel"
                  aria-selected={authMode === "link"}
                  onClick={() => switchAuthMode("link")}
                  onKeyDown={handleAuthModeKeyDown}
                  tabIndex={authMode === "link" ? 0 : -1}
                  className={authMode === "link" ? "h-9 rounded-[7px] bg-white text-sm font-medium text-[var(--ds-logo-ink)] shadow-sm sm:h-10" : "h-9 rounded-[7px] text-sm font-medium text-white/62 sm:h-10"}
                >
                  Email link
                </button>
                <button
                  id="auth-password-tab"
                  type="button"
                  role="tab"
                  aria-controls="auth-method-panel"
                  aria-selected={authMode === "password"}
                  onClick={() => switchAuthMode("password")}
                  onKeyDown={handleAuthModeKeyDown}
                  tabIndex={authMode === "password" ? 0 : -1}
                  className={authMode === "password" ? "h-9 rounded-[7px] bg-white text-sm font-medium text-[var(--ds-logo-ink)] shadow-sm sm:h-10" : "h-9 rounded-[7px] text-sm font-medium text-white/62 sm:h-10"}
                >
                  Account
                </button>
              </div>

              <div id="auth-method-panel" role="tabpanel" aria-labelledby={`auth-${authMode}-tab`} className="space-y-2.5">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-white/84 sm:text-sm">Email address</span>
                <input
                  className="h-11 w-full rounded-[10px] border border-white/12 bg-white/10 px-3.5 text-base font-semibold text-white shadow-sm outline-none placeholder:text-white/38 focus:border-[var(--ds-accent)] focus:ring-4 focus:ring-[var(--ds-accent-soft)] disabled:bg-white/5 disabled:text-white/64"
                  autoCapitalize="none"
                  autoComplete="email"
                  disabled={(authMode === "link" && step !== "email") || isSubmitting}
                  enterKeyHint="next"
                  inputMode="email"
                  name="email"
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                  required={supabaseConfigured}
                  spellCheck={false}
                  type="email"
                  value={email}
                />
              </label>

              {authMode === "password" ? (
                <>
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-white/84 sm:text-sm">Password</span>
                    <input
                      className="h-11 w-full rounded-[10px] border border-white/12 bg-white/10 px-3.5 text-base font-semibold text-white shadow-sm outline-none placeholder:text-white/38 focus:border-[var(--ds-accent)] focus:ring-4 focus:ring-[var(--ds-accent-soft)]"
                      autoComplete={passwordMode === "signup" ? "new-password" : "current-password"}
                      disabled={isSubmitting}
                      minLength={passwordMode === "signup" ? 8 : undefined}
                      name="password"
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Your password"
                      required={supabaseConfigured}
                      type="password"
                      value={password}
                    />
                  </label>
                </>
              ) : null}

              {authMode === "link" && step === "code" ? (
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-white/84 sm:text-sm">Verification code</span>
                  <input
                    ref={codeInputRef}
                    className="h-11 w-full rounded-[10px] border border-white/12 bg-white/10 px-3.5 text-center text-xl font-medium tracking-[0.4em] text-white shadow-sm outline-none placeholder:text-white/38 placeholder:tracking-normal focus:border-[var(--ds-accent)] focus:ring-4 focus:ring-[var(--ds-accent-soft)]"
                    autoComplete="one-time-code"
                    enterKeyHint="done"
                    inputMode="numeric"
                    maxLength={CODE_LENGTH}
                    name="verification-code"
                    onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH))}
                    onPaste={handleCodePaste}
                    pattern="[0-9]*"
                    placeholder="000000"
                    required
                    type="text"
                    value={code}
                  />
                </label>
              ) : null}
              </div>

              {visibleNotice ? (
                <p role="status" className="rounded-[8px] border border-sky-300/30 bg-sky-400/12 px-3.5 py-2.5 text-xs font-bold leading-5 text-sky-100 sm:text-sm">
                  {visibleNotice}
                </p>
              ) : null}

              {error ? (
                <p className="rounded-[8px] border border-white/15 bg-white/8 px-3.5 py-2.5 text-xs font-bold leading-5 text-white/85 sm:text-sm" role="alert">
                  {error}
                </p>
              ) : null}

              <button
                className="ds-auth-primary h-11 w-full px-4 text-sm font-semibold disabled:pointer-events-none disabled:opacity-50 sm:h-12 sm:text-base"
                disabled={
                  isBusy
                  || !canSubmit
                  || (authMode === "link" && step === "sent" && resendCooldown > 0)
                }
                type="submit"
              >
                {submitLabel(authMode, passwordMode, step, supabaseConfigured, isSubmitting)}
              </button>
              </fieldset>
            </form>
            <Link
              to={accountModePath(passwordMode === "signup" ? "signin" : "signup")}
              state={{ from: postAuthPath }}
              aria-disabled={isBusy || undefined}
              tabIndex={isBusy ? -1 : undefined}
              onClick={(event) => { if (isBusy) event.preventDefault(); }}
              className="inline-flex min-h-9 items-center self-start text-sm font-medium text-sky-100 underline decoration-white/30 underline-offset-4 aria-disabled:opacity-50"
            >
              {passwordMode === "signup" ? "I already have an account. Sign in" : "I don't have an account"}
            </Link>
            {supabaseConfigured ? (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={handleGuestSignIn}
                  disabled={isBusy}
                  className="h-10 w-full rounded-[10px] border border-white/16 bg-white/5 px-4 text-sm font-semibold text-white transition-colors hover:bg-white/10 active:bg-white/12 disabled:opacity-50 sm:h-11"
                >
                  {isGuestLoading ? "Opening guest workspace…" : "Continue as guest"}
                </button>
                <p className="text-[11px] leading-[1.45] text-[var(--ds-fg-3)]">Guest scans stay with this browser session. An email account lets you return on another device.</p>
              </div>
            ) : null}
            <p className="ds-auth-footnote !mt-2.5 !pt-2.5 !leading-[1.45]">Review AI suggestions before relying on them. A photo cannot confirm that a part works.</p>

            {authMode === "link" && step !== "email" ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={handleUseDifferentEmail}
                    disabled={isBusy}
                    className="h-10 rounded-[10px] border border-white/12 bg-white/5 px-3 text-sm font-medium text-white shadow-sm active:bg-white/10"
                  >
                    Use another email
                  </button>
                  <button
                    type="button"
                    onClick={handleResendLink}
                    className="h-10 rounded-[10px] border border-white/12 bg-white/5 px-3 text-sm font-medium text-white shadow-sm active:bg-white/10 disabled:pointer-events-none disabled:opacity-50"
                    disabled={isBusy || resendCooldown > 0}
                  >
                    {resendCooldown > 0 ? `Send in ${resendCooldown}s` : "Send another link"}
                  </button>
                </div>
                {step === "sent" ? (
                  <button
                    type="button"
                    onClick={handleShowCodeEntry}
                    disabled={isBusy}
                    className="text-sm font-medium text-sky-100 underline decoration-white/30 underline-offset-4"
                  >
                    I have a code
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </section>
      </section>
    </main>
  );
}

function OAuthButton({
  brand,
  disabled,
  isLoading,
  label,
  loadingLabel,
  onClick,
}: {
  brand: string;
  disabled: boolean;
  isLoading: boolean;
  label: string;
  loadingLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="ds-auth-oauth grid h-11 w-full grid-cols-[40px_1fr_40px] items-center px-4 text-sm font-semibold disabled:pointer-events-none disabled:opacity-50 sm:h-12 sm:text-base"
      disabled={disabled}
    >
      <span className="text-lg font-medium text-[#24292F]" aria-hidden="true">
        {brand}
      </span>
      <span>{isLoading ? loadingLabel : label}</span>
      <span />
    </button>
  );
}

function submitLabel(
  authMode: AuthMode,
  passwordMode: PasswordMode,
  step: AuthStep,
  supabaseConfigured: boolean,
  isSubmitting: boolean,
) {
  if (isSubmitting) {
    if (authMode === "password") {
      return passwordMode === "signup" ? "Creating account..." : "Checking password...";
    }
    return step === "code" ? "Checking code..." : "Sending link...";
  }

  if (!supabaseConfigured) {
    return "Auth unavailable";
  }

  if (authMode === "password") {
    return passwordMode === "signup" ? "Create account" : "Sign in to scanner";
  }

  if (step === "code") {
    return "Verify code";
  }

  return step === "sent" ? "Send another link" : "Send sign-in link";
}
