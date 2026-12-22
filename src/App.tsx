import type { ReactNode } from "react";
import { Fragment, lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Auth from "./screens/Auth";
import History from "./screens/History";
import { getVerifiedAuthUser, subscribeToAuthChanges } from "./services/auth";
import { getAccountScope, setActiveAccount } from "./lib/accountScope";

const loadScanner = () => import("./screens/Scanner");
const loadResult = () => import("./screens/Result");
const Scanner = lazy(loadScanner);
const Result = lazy(loadResult);
const Chat = lazy(() => import("./screens/Chat"));
const EarlyAccess = lazy(() => import("./screens/EarlyAccess"));
const Pricing = lazy(() => import("./screens/Pricing"));
const Shop = lazy(() => import("./screens/Shop"));
const ShopNewJob = lazy(() => import("./screens/ShopNewJob"));
const ShopJob = lazy(() => import("./screens/ShopJob"));
const Account = lazy(() => import("./screens/Account"));
// Load capture & result tools on app routes after the intro.
if (window.location.pathname !== "/" && !window.location.pathname.startsWith("/intro")) {
  void loadScanner().catch(() => {});
  setTimeout(() => void loadResult().catch(() => {}), 400);
}

type AuthStatus = "checking" | "allowed" | "blocked";

function IntroEntry() {
  useEffect(() => { window.location.replace("/intro/index.html"); }, []);
  return <main className="flex min-h-dvh items-center justify-center bg-[var(--ds-bg)] text-[var(--ds-fg-3)]"><a href="/intro/index.html">Open DeepSpec</a></main>;
}

function RootEntry() {
  const [status, setStatus] = useState<AuthStatus>("checking");

  useEffect(() => {
    let isMounted = true;
    getVerifiedAuthUser()
      .then((user) => {
        if (isMounted) {
          setActiveAccount(user?.id ?? null);
          setStatus(user ? "allowed" : "blocked");
        }
      })
      .catch(() => {
        if (isMounted) {
          setActiveAccount(null);
          setStatus("blocked");
        }
      });
    return () => { isMounted = false; };
  }, []);

  useEffect(() => {
    if (status === "blocked") window.location.replace("/intro/index.html");
  }, [status]);

  if (status === "allowed") return <Navigate to="/scan" replace />;
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--ds-bg)] px-4 text-center text-sm font-bold text-[var(--ds-fg-3)]">
      {status === "checking" ? "Checking your session..." : <a href="/intro/index.html">Open DeepSpec</a>}
    </main>
  );
}

function RequireAuth({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [status, setStatus] = useState<AuthStatus>("checking");
  const [userId, setUserId] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;
    let unsubscribe: () => void = () => undefined;
    let revision = 0;
    const applyUser = (user: { id: string } | null) => {
      setActiveAccount(user?.id ?? null);
      setUserId(user?.id ?? null);
      setStatus(user ? "allowed" : "blocked");
    };

    getVerifiedAuthUser()
      .then((user) => {
        if (isMounted && revision === 0) {
          applyUser(user);
        }
      })
      .catch(() => {
        if (isMounted && revision === 0) {
          applyUser(null);
        }
      });

    subscribeToAuthChanges((user) => {
      if (isMounted) {
        revision += 1;
        applyUser(user);
      }
    }, (pendingUserId) => {
      if (!isMounted) return;
      revision += 1;
      setStatus((current) => current === "allowed" && getAccountScope().userId === pendingUserId ? current : "checking");
    }).then((cleanup) => {
      if (isMounted) {
        unsubscribe = cleanup;
      } else {
        cleanup();
      }
    }).catch(() => {
      if (isMounted) {
        setStatus((current) => (
          current === "checking" ? "blocked" : current
        ));
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  if (status === "checking") {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[var(--ds-bg)] px-4 text-center text-sm font-bold text-[var(--ds-fg-3)]">
        Checking your session...
      </main>
    );
  }

  if (status === "blocked") {
    return <Navigate to="/auth" replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />;
  }

  return <Fragment key={userId}>{children}</Fragment>;
}

function ScannerRouteFallback() {
  return (
    <main className="flex min-h-dvh items-center justify-center bg-[var(--ds-bg)] px-4 text-center text-sm font-bold text-[var(--ds-fg-3)]">
      Opening DeepSpec...
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/auth" element={<Auth />} />
      <Route path="/demo" element={<Navigate to="/scan" replace />} />
      <Route path="/intro" element={<IntroEntry />} />
      <Route path="/" element={<RootEntry />} />
      <Route
        path="/scan"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <Scanner />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/history"
        element={
          <RequireAuth>
            <History />
          </RequireAuth>
        }
      />
      <Route
        path="/early-access"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <EarlyAccess />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/pricing"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <Pricing />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/shop"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <Shop />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/shop/new"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <ShopNewJob />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/shop/jobs/:jobId"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <ShopJob />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/account"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <Account />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/result"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <Result />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/result/:id"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <Result />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route
        path="/result/:id/chat"
        element={
          <RequireAuth>
            <Suspense fallback={<ScannerRouteFallback />}>
              <Chat />
            </Suspense>
          </RequireAuth>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
