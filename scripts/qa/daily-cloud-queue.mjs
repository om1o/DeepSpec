import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const READY_LABEL = "daily-cloud-ready";
const REGRESSION_LABEL = "daily-cloud-regression";
const BRANCH_PREFIX = "codex/daily-deepspec-issue-";
const ALLOWED_FILE = /^src\/(?:components|hooks|lib|screens|services|styles)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+(?:\.(?:test|spec|module))?\.(?:ts|tsx|css)$/;
const RESTRICTED_FILE = /auth|billing|session|security|entitlement|supabase|cloudSync|cloudHistory|token|password|credential|secret|permission|checkout|config/i;

function issueIsEligible(issue, regressionOnly = false) {
  const labels = issue.labels?.map((label) => label.name) ?? [];
  return Number.isSafeInteger(issue.number) && issue.number > 0 &&
    issue.state === "open" && !issue.pull_request &&
    Array.isArray(issue.assignees) && issue.assignees.length === 0 &&
    labels.includes(READY_LABEL) && (!regressionOnly || labels.includes(REGRESSION_LABEL));
}

function branchFor(issueNumber) {
  return BRANCH_PREFIX + issueNumber;
}

function existingWork(issueNumber, pulls) {
  const closesIssue = new RegExp(String.raw`(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?)\s+#${issueNumber}(?!\d)`, "i");
  return pulls.some((pull) => pull.head?.ref === branchFor(issueNumber) || closesIssue.test(pull.body ?? ""));
}

function assertTrustedRun() {
  const { DAILY_CLOUD_DEFAULT_BRANCH, GITHUB_EVENT_NAME, GITHUB_REF, GITHUB_SHA } = process.env;
  if (!DAILY_CLOUD_DEFAULT_BRANCH || GITHUB_REF !== `refs/heads/${DAILY_CLOUD_DEFAULT_BRANCH}` ||
      !["schedule", "workflow_dispatch"].includes(GITHUB_EVENT_NAME) ||
      !/^[0-9a-f]{40}$/.test(GITHUB_SHA ?? "")) {
    throw new Error("Daily code work requires a trusted default-branch workflow run.");
  }
}

function githubClient() {
  const { GH_TOKEN, GITHUB_REPOSITORY } = process.env;
  if (!GH_TOKEN || !/^[\w.-]+\/[\w.-]+$/.test(GITHUB_REPOSITORY ?? "")) {
    throw new Error("GitHub credentials or repository identity are missing.");
  }
  const base = `https://api.github.com/repos/${GITHUB_REPOSITORY}`;

  return async function request(path, { missingOk = false, payload } = {}) {
    const response = await fetch(base + path, {
      method: payload ? "POST" : "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${GH_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: payload ? JSON.stringify(payload) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 404 && missingOk) return null;
    if (!response.ok) throw new Error(`GitHub API ${path.split("?")[0]} returned HTTP ${response.status}.`);
    return response.json();
  };
}

async function* pages(request, path, params) {
  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams({ ...params, per_page: "100", page: String(page) });
    const items = await request(`${path}?${query}`);
    if (!Array.isArray(items)) throw new Error("GitHub returned an unexpected list.");
    yield* items;
    if (items.length < 100) return;
  }
}

export async function selectIssue(request, regressionOnly) {
  const pulls = [];
  for await (const pull of pages(request, "/pulls", { state: "open" })) pulls.push(pull);
  const labels = regressionOnly ? `${READY_LABEL},${REGRESSION_LABEL}` : READY_LABEL;
  for await (const issue of pages(request, "/issues", {
    state: "open",
    assignee: "none",
    sort: "created",
    direction: "asc",
    labels,
  })) {
    if (!issueIsEligible(issue, regressionOnly) || existingWork(issue.number, pulls)) continue;
    const branch = branchFor(issue.number);
    if (!await request(`/git/ref/heads/${branch}`, { missingOk: true })) return { branch, issue };
  }
  return null;
}

function output(name, value) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

async function select() {
  if (process.env.DAILY_CLOUD_ALLOW_WORK !== "true") {
    output("next_action", "Automated coding is disabled or missing its approved credentials.");
    return;
  }
  assertTrustedRun();
  const regressionOnly = process.env.DAILY_CLOUD_HAS_REGRESSION === "true";
  const selection = await selectIssue(githubClient(), regressionOnly);
  if (!selection) {
    output("next_action", regressionOnly ? "Review the QA failure and approve a regression issue." : "No approved, unowned issue is waiting.");
    return;
  }
  const { branch, issue } = selection;
  const taskFile = process.env.DAILY_CLOUD_TASK_FILE;
  if (!taskFile) throw new Error("DAILY_CLOUD_TASK_FILE is required when work is selected.");
  // Issue text is untrusted even when a maintainer approves the issue for this workflow.
  writeFileSync(taskFile, JSON.stringify({
    issue: issue.number,
    title: String(issue.title ?? "").slice(0, 256),
    description: String(issue.body ?? "").replace(/<!--[\s\S]*?-->/g, "").slice(0, 6000),
  }, null, 2) + "\n");
  output("issue", issue.number);
  output("branch", branch);
  output("next_action", `Working on approved issue #${issue.number}.`);
}

function git(...args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 1024 * 1024 });
}

function validatePatch() {
  const changes = git("diff", "--cached", "--name-status", "--no-renames", "-z").split("\0").slice(0, -1);
  if (changes.length === 0 || changes.length > 16 || changes.length % 2 !== 0) {
    throw new Error("Expected a staged patch touching one to eight files.");
  }

  for (let index = 0; index < changes.length; index += 2) {
    const [status, file] = changes.slice(index, index + 2);
    if (!["A", "M"].includes(status) || !ALLOWED_FILE.test(file) || RESTRICTED_FILE.test(file) ||
        !git("ls-files", "--stage", "--", file).startsWith("100644 ")) {
      throw new Error("Patch changes files outside the approved source and test scope.");
    }
  }

  const stats = git("diff", "--cached", "--numstat", "--no-renames", "-z").split("\0").filter(Boolean);
  let changedLines = 0;
  for (const entry of stats) {
    const [added, removed] = entry.split("\t");
    if (!/^\d+$/.test(added ?? "") || !/^\d+$/.test(removed ?? "")) {
      throw new Error("The staged patch contains a binary file.");
    }
    changedLines += Number(added) + Number(removed);
  }
  if (changedLines < 1 || changedLines > 350) throw new Error("Expected one to 350 changed lines.");
  const diff = git("diff", "--cached", "--no-ext-diff", "--no-textconv");
  if (Buffer.byteLength(diff) > 64 * 1024) throw new Error("The staged patch is larger than 64 KiB.");
  git("diff", "--cached", "--check");
}

async function publish() {
  assertTrustedRun();
  const request = githubClient();
  const issueNumber = Number(process.env.DAILY_CLOUD_ISSUE);
  const branch = process.env.DAILY_CLOUD_BRANCH;
  const commit = process.env.DAILY_CLOUD_COMMIT;
  if (!Number.isSafeInteger(issueNumber) || issueNumber < 1 || branch !== branchFor(issueNumber) ||
      !/^[0-9a-f]{40}$/.test(commit ?? "")) {
    throw new Error("Daily draft publication requires a valid issue, branch, and verified commit.");
  }

  const head = await request(`/git/ref/heads/${branch}`);
  if (head?.object?.sha !== commit) throw new Error("The remote branch does not match the verified commit.");
  const owner = process.env.GITHUB_REPOSITORY.split("/")[0];
  const base = process.env.DAILY_CLOUD_DEFAULT_BRANCH;
  const query = new URLSearchParams({ state: "open", head: `${owner}:${branch}`, base });
  const [existing] = await request(`/pulls?${query}`);
  if (existing?.html_url) {
    output("pr_url", existing.html_url);
    return;
  }

  const issue = await request(`/issues/${issueNumber}`);
  if (!issueIsEligible(issue)) throw new Error("The issue is no longer approved or unowned.");
  const runId = process.env.GITHUB_RUN_ID;
  const evidence = /^\d+$/.test(runId ?? "")
    ? `\n\n[Daily workflow evidence](https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${runId})`
    : "";
  const pull = await request("/pulls", {
    payload: {
      base,
      head: branch,
      draft: true,
      title: `Daily DeepSpec work for #${issueNumber}`,
      body: `Refs #${issueNumber}\n\nVerified commit: ${commit}${evidence}\n\nReview the patch and daily workflow evidence before merging.`,
    },
  });
  if (!pull.html_url) throw new Error("GitHub did not return a draft pull request URL.");
  output("pr_url", pull.html_url);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    switch (process.argv[2]) {
      case "select": await select(); break;
      case "validate-patch": validatePatch(); break;
      case "publish": await publish(); break;
      default: throw new Error("Use select, validate-patch, or publish.");
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
