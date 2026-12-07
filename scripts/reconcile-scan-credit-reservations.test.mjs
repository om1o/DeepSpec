import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { parseReconcileArgs, runReconcileReservations } from "./reconcile-scan-credit-reservations.mjs";

describe("reconcile-scan-credit-reservations CLI", () => {
  it("defaults to fail-closed settlement and parses scoped options", () => {
    expect(parseReconcileArgs([])).toEqual({
      asOf: null,
      chargeUnknown: true,
      help: false,
      userId: null,
    });
    expect(
      parseReconcileArgs([
        "--release",
        "--user-id",
        "11111111-2222-4333-8444-555555555555",
        "--as-of",
        "2026-12-07T02:00:00Z",
      ]),
    ).toEqual({
      asOf: "2026-12-07T02:00:00.000Z",
      chargeUnknown: false,
      help: false,
      userId: "11111111-2222-4333-8444-555555555555",
    });
  });

  it("rejects invalid arguments before contacting Supabase", () => {
    expect(() => parseReconcileArgs(["--user-id", "not-a-uuid"])).toThrow(/valid UUID/);
    expect(() => parseReconcileArgs(["--as-of", "bad-date"])).toThrow(/ISO-8601/);
    expect(() => parseReconcileArgs(["--bogus"])).toThrow(/Unknown argument/);
  });

  it("invokes the reconciliation RPC using SUPABASE_SECRET_KEY before legacy fallback", async () => {
    const rpc = vi.fn(async () => ({
      data: {
        as_of: "2026-12-07T02:00:00.000Z",
        charge_unknown: true,
        reconciled_count: 1,
        charged_count: 1,
        released_count: 0,
        inactive_count: 0,
        reservation_ids: ["hold-1"],
      },
      error: null,
    }));
    const createClient = vi.fn(() => ({ rpc }));

    const result = await runReconcileReservations(
      ["--as-of", "2026-12-07T02:00:00Z"],
      {
        SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_SECRET_KEY: "sb_secret_primary",
        SUPABASE_SERVICE_ROLE_KEY: "legacy_role_key",
      },
      createClient,
    );

    expect(createClient).toHaveBeenCalledWith(
      "https://example.supabase.co",
      "sb_secret_primary",
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    expect(rpc).toHaveBeenCalledWith("reconcile_expired_scan_credit_reservations", {
      p_as_of: "2026-12-07T02:00:00.000Z",
      p_charge_unknown: true,
      p_user_id: null,
    });
    expect(result.exitCode).toBe(0);
    expect(result.summary).toMatchObject({ reconciled_count: 1, charged_count: 1 });
  });

  it("fails closed when admin credentials are missing or the RPC errors", async () => {
    await expect(runReconcileReservations([], {})).rejects.toThrow(/Missing SUPABASE_URL/);

    const createClient = vi.fn(() => ({
      rpc: vi.fn(async () => ({ data: null, error: { code: "PGRST202" } })),
    }));
    await expect(
      runReconcileReservations(
        [],
        { SUPABASE_URL: "https://example.supabase.co", SUPABASE_SECRET_KEY: "sb_secret_primary" },
        createClient,
      ),
    ).rejects.toThrow(/reconcile_expired_scan_credit_reservations/);
  });

  it("migration defines bounded expiry, append-only audit privileges, and service-only RPC grants", () => {
    const migration = readFileSync(
      join(process.cwd(), "supabase/migrations/20261206204000_scan_credit_reservation_expiry.sql"),
      "utf8",
    );
    expect(migration).toContain("add column if not exists expires_at timestamptz");
    expect(migration).toContain("create table if not exists public.scan_credit_reservation_expirations");
    expect(migration).toContain("alter table public.scan_credit_reservation_expirations enable row level security");
    expect(migration).toContain("revoke all on public.scan_credit_reservation_expirations from public, anon, authenticated, service_role");
    expect(migration).toContain("grant select, insert on public.scan_credit_reservation_expirations to service_role");
    expect(migration).toContain("create or replace function public.reconcile_expired_scan_credit_reservations");
    expect(migration).toContain("create or replace function public.reserve_scan_credit(p_user_id uuid, p_free_eligible boolean)");
    expect(migration).toContain("security invoker");
    expect(migration).toContain("set search_path = ''");
    expect(migration).toContain("notify pgrst, 'reload schema'");
  });
});
