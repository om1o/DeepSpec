// @vitest-environment node
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path) => readFileSync(path, "utf8");
const list = (...args) => execFileSync(process.execPath, ["scripts/tools.mjs", ...args], { encoding: "utf8" });
const files = (dir, extension) => readdirSync(dir, { recursive: true })
  .filter((file) => file.endsWith(extension) && !file.includes(".test."))
  .map((file) => `${dir}/${file.replaceAll("\\", "/")}`);

describe("backend and tools directory", () => {
  it("lists every npm command once and keeps script links next to their commands", () => {
    const output = list();
    expect(output).toContain("Start here");
    expect(output).not.toContain("[]");
    const { scripts } = JSON.parse(read("package.json"));
    const rows = output.split("\n").filter((line) => line.startsWith("npm run "));
    expect(rows.map((line) => line.split(" ")[2]).sort()).toEqual(Object.keys(scripts).sort());
    for (const [name, command] of Object.entries(scripts)) {
      const row = rows.find((line) => line.startsWith(`npm run ${name} `));
      for (const path of command.match(/scripts\/[\w/-]+\.mjs/g) ?? []) expect(row).toContain(path);
    }
  });

  it("covers the runtime, data checks, tooling and workflows with working links", () => {
    const guide = read("docs/BACKEND_AND_TOOLS.md");
    const paths = [...guide.matchAll(/\]\(\.\.\/([^)]+)\)/g)].map((match) => match[1]);
    for (const path of paths) expect(existsSync(path), path).toBe(true);
    for (const [dir, ext] of [
      ["server", ".ts"], ["scripts", ".mjs"], ["supabase/functions", ".ts"],
      ["supabase/tests", ".sql"], [".github/workflows", ".yml"],
    ]) expect(paths).toEqual(expect.arrayContaining(files(dir, ext)));
  });

  it("matches each deployed path and its HTTP method to the source", () => {
    const routes = list().split("\n").filter((line) => /^(GET|POST) \/api\//.test(line));
    const deployed = Object.keys(JSON.parse(read("vercel.json")).functions);
    expect(routes.map((row) => row.split(" ")[1].slice(1) + ".ts").sort()).toEqual(deployed.sort());
    for (const row of routes) {
      const [method, route] = row.split(" ");
      const path = route.slice(1) + ".ts";
      expect(row).toContain(path);
      expect(read(path)).toContain(`request.method !== "${method}"`);
    }
  });

  it("can narrow a search without running the listed tools", () => {
    const result = list("BILLING", "replay");
    expect(result).toContain("npm run verify:billing-webhook-replay");
    expect(result).toContain("scripts/verify-billing-webhook-replay.mjs");
    expect(result).not.toContain("npm run verify:billing-checkout");
    expect(list("outcome")).toContain("20261126193037_service_outcome_evaluation_consent.sql");
    const missing = spawnSync(process.execPath, ["scripts/tools.mjs", "no-such-tool"], { encoding: "utf8" });
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("No matches");
  });

  it("keeps the read-only SQL inventory aligned with migration declarations", () => {
    const inventory = read("supabase/diagnostics/backend_inventory.sql");
    const migrations = files("supabase/migrations", ".sql").map(read).join("\n");
    const expected = [...migrations.matchAll(/^create (?:or replace )?(table|view|function) (?:if not exists )?((?:public|private)\.\w+)/gim)]
      .map(([, kind, name]) => `${kind} ${name}`);
    const actual = [...inventory.matchAll(/'(table|view|function)', '((?:public|private)\.\w+)/g)]
      .map(([, kind, name]) => `${kind} ${name}`);
    expect(actual.sort()).toEqual([...new Set(expected)].sort());
    expect(inventory).toContain("scan-images");
    expect(inventory).not.toMatch(/\b(insert|update|delete|alter|create|drop|truncate|grant|revoke)\b/i);
  });
});
