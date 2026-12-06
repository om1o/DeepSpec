// @vitest-environment node

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "vitest";

it("loads both emitted Vercel handlers in Node and rejects GET before invoking a provider", () => {
  const output = mkdtempSync(join(tmpdir(), "deepspec-api-"));
  try {
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc");
    execFileSync(process.execPath, [
      tsc, "--ignoreConfig", "--module", "NodeNext", "--target", "ES2022",
      "--types", "node", "--skipLibCheck", "--outDir", output, "api/identify.ts", "api/chat.ts",
    ], { stdio: "inherit" });
    writeFileSync(join(output, "package.json"), '{"type":"module"}');

    // Bypass Vitest's resolver, which also accepts extensionless imports.
    execFileSync(process.execPath, ["--input-type=module", "--eval", `
      import assert from "node:assert/strict";
      import identify from "./api/identify.js";
      import chat from "./api/chat.js";

      for (const handler of [identify, chat]) {
        let status;
        let body;
        const response = {
          setHeader() {},
          status(code) { status = code; return response; },
          json(value) { body = value; },
        };
        await handler({ method: "GET" }, response);
        assert.equal(status, 405);
        assert.equal(body.error.code, "method_not_allowed");
      }
    `], { cwd: output, stdio: "inherit" });
  } finally {
    rmSync(output, { recursive: true });
  }
}, 30_000);
