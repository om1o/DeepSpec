import { createSupabaseAdminClient, getSupabaseAdminKey } from "./supabaseAdmin.shared.js";

// Every caller needs a verified Supabase session. Scan and chat accept guests
// and enforce their own usage limits.

type SessionEnv = Record<string, string | undefined>;

export type SessionDecision =
  | { ok: true; userId?: string }
  | { ok: false; status: number; body: { error: { code: string; message: string } } };

const createSessionClient = createSupabaseAdminClient as unknown as (
  url: string,
  key: string,
  options?: unknown,
) => {
  auth: {
    getUser: (token: string) => Promise<{
      data: { user: { id: string; is_anonymous?: boolean } | null };
      error: unknown;
    }>;
  };
};

export async function requireSession(
  headers: Record<string, string | string[] | undefined>,
  env: SessionEnv,
  allowGuest = false,
): Promise<SessionDecision> {
  const token = parseBearerToken(headers.authorization ?? headers.Authorization);
  if (!token) {
    return {
      ok: false,
      status: 401,
      body: { error: { code: "missing_session", message: "Sign in to use DeepSpec." } },
    };
  }

  const supabaseUrl = env.SUPABASE_URL?.trim() || env.VITE_SUPABASE_URL?.trim();
  const serviceRoleKey = getSupabaseAdminKey(env);
  if (!supabaseUrl || !serviceRoleKey) {
    return {
      ok: false,
      status: 500,
      body: { error: { code: "not_configured", message: "DeepSpec session enforcement is not configured." } },
    };
  }

  const supabase = createSessionClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  let verification: Awaited<ReturnType<typeof supabase.auth.getUser>>;
  try {
    verification = await supabase.auth.getUser(token);
  } catch {
    return sessionUnavailable();
  }

  const { data, error } = verification;
  if (isRetryableSessionError(error)) {
    return sessionUnavailable();
  }
  if (error || !data.user || (!allowGuest && data.user.is_anonymous === true)) {
    return {
      ok: false,
      status: 401,
      body: { error: { code: "invalid_session", message: "DeepSpec could not verify your session." } },
    };
  }

  return { ok: true, userId: data.user.id };
}

function sessionUnavailable(): SessionDecision {
  return {
    ok: false,
    status: 503,
    body: {
      error: {
        code: "session_unavailable",
        message: "DeepSpec cannot verify your session right now. Please try again shortly.",
      },
    },
  };
}

function isRetryableSessionError(error: unknown) {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { name?: unknown; status?: unknown };
  const status = typeof candidate.status === "number" ? candidate.status : null;
  const name = typeof candidate.name === "string" ? candidate.name : "";
  return status === 0
    || (status !== null && status >= 500)
    || name === "AuthRetryableFetchError"
    || name === "AuthUnknownError";
}

function parseBearerToken(value: string | string[] | undefined): string | null {
  const header = Array.isArray(value) ? value[0] : value;
  const match = typeof header === "string" ? header.match(/^Bearer\s+(.+)$/i) : null;
  return match ? match[1].trim() : null;
}
