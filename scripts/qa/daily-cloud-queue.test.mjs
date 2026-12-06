import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { selectIssue } from "./daily-cloud-queue.mjs";

const script = resolve("scripts/qa/daily-cloud-queue.mjs");
const temporaryRepos = [];

afterEach(() => {
  for (const repo of temporaryRepos.splice(0)) rmSync(repo, { recursive: true, force: true });
});

function issue(number, { labels = [], ...overrides } = {}) {
  return {
    number,
    state: "open",
    assignees: [],
    labels: ["daily-cloud-ready", ...labels].map((name) => ({ name })),
    ...overrides,
  };
}

describe("daily cloud queue", () => {
  it("chooses the oldest approved, unassigned issue without matching open work", async () => {
    const candidate = issue(16);
    const request = vi.fn(async (path) => {
      if (path.startsWith("/pulls?")) return [{ body: "Refs #13" }];
      if (path.startsWith("/issues?")) return [
        issue(11, { pull_request: {} }),
        issue(12, { assignees: ["owner"] }),
        issue(13),
        issue(14, { state: "closed" }),
        issue(15),
        candidate,
        issue(17),
      ];
      return path.endsWith("/codex/daily-deepspec-issue-15") ? { ref: "existing" } : null;
    });

    await expect(selectIssue(request, false)).resolves.toEqual({
      issue: candidate,
      branch: "codex/daily-deepspec-issue-16",
    });
    expect(request.mock.calls.find(([path]) => path.startsWith("/issues?"))[0])
      .toContain("state=open&assignee=none&sort=created&direction=asc");
  });

  it("requires the approved regression label when baseline QA fails", async () => {
    const request = vi.fn(async (path) => path.startsWith("/issues?") ? [issue(11)] : []);

    await expect(selectIssue(request, true)).resolves.toBeNull();
    expect(request.mock.calls[1][0]).toContain("labels=daily-cloud-ready%2Cdaily-cloud-regression");
  });
});

function setupPatch() {
  const repo = mkdtempSync(join(tmpdir(), "deepspec-daily-patch-"));
  temporaryRepos.push(repo);
  const git = (...args) => execFileSync("git", args, { cwd: repo, stdio: "pipe" });
  const write = (path, content) => {
    const destination = join(repo, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content);
  };

  git("init", "--quiet");
  write("src/screens/Result.tsx", "export const result = 1;\n");
  git("add", ".");
  git("-c", "user.name=DeepSpec QA", "-c", "user.email=qa@example.invalid", "-c", "commit.gpgsign=false",
    "commit", "-m", "Baseline");
  const validate = () => spawnSync(process.execPath, [script, "validate-patch"], { cwd: repo, encoding: "utf8" });
  return { git, write, validate };
}

describe("daily cloud patch scope", () => {
  it("accepts focused source and test changes", () => {
    const { git, write, validate } = setupPatch();
    write("src/screens/Result.tsx", "export const result = 2;\n");
    write("src/screens/Result.test.tsx", "export const expected = 2;\n");
    git("add", ".");
    expect(validate().status).toBe(0);
  });

  it.each([
    [".github/workflows/ci.yml", "unsafe"],
    ["src/services/auth.ts", "unsafe"],
    ["src/screens/Result.bin.ts", "unsafe"],
    ["src/screens/Result.tsx", Buffer.from([0, 255])],
    ["src/screens/Result.tsx", "large\n".repeat(351)],
  ])("rejects an unsafe staged change to %s", (path, content) => {
    const { git, write, validate } = setupPatch();
    write(path, content);
    git("add", ".");
    expect(validate().status).toBe(1);
  });

  it("rejects an executable mode change and an empty diff", () => {
    const { git, validate } = setupPatch();
    expect(validate().status).toBe(1);
    git("update-index", "--chmod=+x", "--", "src/screens/Result.tsx");
    expect(validate().status).toBe(1);
  });
});
