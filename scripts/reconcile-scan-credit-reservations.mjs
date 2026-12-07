import { createSupabaseAdminClient, readSupabaseAdminKey } from "./supabase-admin-env.mjs";

const USAGE = [
  "Usage: node scripts/reconcile-scan-credit-reservations.mjs [--release] [--user-id <uuid>] [--as-of <iso>]",
  "",
  "Reconciles expired paid scan credit reservations via the service-only",
  "reconcile_expired_scan_credit_reservations RPC.",
  "",
  "Defaults to fail-closed settlement (p_charge_unknown = true) so unknown",
  "provider outcomes never silently authorize additional spend while clearing",
  "abandoned holds before future billing periods.",
  "",
  "Options:",
  "  --release           Release expired holds without charging scans_used.",
  "                      Use only after confirming in provider logs that no",
  "                      inference ran for those reservations.",
  "  --user-id <uuid>    Restrict reconciliation to one account UUID.",
  "  --as-of <iso>       Override the cutoff timestamp (ISO-8601).",
  "  --help              Show this usage text.",
  "",
  "Requires SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SECRET_KEY",
  "(legacy SUPABASE_SERVICE_ROLE_KEY remains a rotation fallback).",
].join("\n");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseReconcileArgs(argv) {
  let chargeUnknown = true;
  let userId = null;
  let asOf = null;
  let help = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--release") {
      chargeUnknown = false;
    } else if (arg === "--user-id") {
      const value = argv[index + 1]?.trim();
      if (!value || !UUID_PATTERN.test(value)) {
        throw new Error("--user-id requires a valid UUID.");
      }
      userId = value;
      index += 1;
    } else if (arg === "--as-of") {
      const value = argv[index + 1]?.trim();
      const parsed = value ? Date.parse(value) : Number.NaN;
      if (!Number.isFinite(parsed)) {
        throw new Error("--as-of requires a valid ISO-8601 timestamp.");
      }
      asOf = new Date(parsed).toISOString();
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { asOf, chargeUnknown, help, userId };
}

export async function runReconcileReservations(argv = process.argv.slice(2), env = process.env, createClientImpl = createSupabaseAdminClient) {
  const parsed = parseReconcileArgs(argv);
  if (parsed.help) {
    return { exitCode: 0, output: USAGE };
  }

  const supabaseUrl = String(env.SUPABASE_URL ?? env.VITE_SUPABASE_URL ?? "").trim();
  const adminKey = readSupabaseAdminKey(env);
  if (!supabaseUrl || !adminKey) {
    throw new Error("Missing SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).");
  }

  const supabase = createClientImpl(supabaseUrl, adminKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await supabase.rpc("reconcile_expired_scan_credit_reservations", {
    p_as_of: parsed.asOf ?? new Date().toISOString(),
    p_charge_unknown: parsed.chargeUnknown,
    p_user_id: parsed.userId,
  });
  if (error || !data || typeof data !== "object") {
    throw new Error("Could not execute reconcile_expired_scan_credit_reservations.");
  }

  return {
    exitCode: 0,
    output: JSON.stringify(data, null, 2),
    summary: data,
  };
}

if (import.meta.main) {
  try {
    const result = await runReconcileReservations();
    console.log(result.output);
    process.exitCode = result.exitCode;
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Scan credit reconciliation failed.");
    process.exitCode = 1;
  }
}
