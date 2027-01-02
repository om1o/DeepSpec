// @vitest-environment node
import { describe, expect, it } from "vitest";
import { fixtureCredentials, fixtureResponse } from "./daily-synthetic.mjs";

describe("daily loopback identities", () => {
  it("requires fixture credentials and distinguishes a guest from a confirmed account", () => {
    expect(fixtureResponse("/auth/v1/token", "POST", {}, {}).status).toBe(400);
    const account = fixtureResponse("/auth/v1/token", "POST", {}, fixtureCredentials).body;
    const guest = fixtureResponse("/auth/v1/signup", "POST", {}, {}).body;
    expect(account.user.email_confirmed_at).toBeTruthy();
    expect(account.user.is_anonymous).toBe(false);
    expect(guest.user.is_anonymous).toBe(true);
    expect(guest.user.id).not.toBe(account.user.id);
    const headers = { authorization: "Bearer " + guest.access_token };
    expect(fixtureResponse("/auth/v1/user", "GET", headers).body).toEqual(guest.user);
    expect(fixtureResponse("/auth/v1/logout", "POST", headers).status).toBe(204);
    expect(fixtureResponse("/auth/v1/user", "GET", headers).status).toBe(401);
    expect(fixtureResponse("/auth/v1/user", "GET", { authorization: "Bearer other" }).status).toBe(401);
  });

  it("simulates a free scan credit only for an eligible signed-in fixture", () => {
    const guest = fixtureResponse("/auth/v1/signup", "POST", {}, {}).body;
    const reserve = eligible => fixtureResponse("/rest/v1/rpc/reserve_scan_credit", "POST", {}, {
      p_user_id: guest.user.id, p_free_eligible: eligible,
    }).body;
    expect(reserve(true)).toEqual({ ok: true, reservation_id: null });
    expect(reserve(false)).toEqual({ ok: false });
    fixtureResponse("/auth/v1/logout", "POST", { authorization: "Bearer " + guest.access_token });
    expect(reserve(true)).toEqual({ ok: false });
  });

  it("does not acknowledge database or storage writes", () => {
    for (const path of ["/rest/v1/scan_lookups", "/storage/v1/object/scan-images/demo"]) {
      expect(fixtureResponse(path, "POST", {}).status).toBeGreaterThanOrEqual(400);
    }
  });
});
