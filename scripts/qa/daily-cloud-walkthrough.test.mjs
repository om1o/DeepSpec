// @vitest-environment node
import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectWebKitScreen } from "./daily-cloud-walkthrough.mjs";

function browserWorker() {
  const worker = new EventEmitter();
  worker.terminate = vi.fn(() => worker.emit("exit", 1));
  return worker;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("WebKit viewport shutdown", () => {
  it("bounds only teardown and preserves failures recorded before shutdown", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const worker = browserWorker();
    const results = collectWebKitScreen(worker, 2);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(worker.terminate).not.toHaveBeenCalled();
    const rows = [{ id: "a", status: "pass" }, { id: "b", status: "fail" }];
    worker.emit("message", rows);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
    expect(await results).toEqual(rows);
  });

  it("leaves clean shutdown alone and clears the timer", async () => {
    vi.useFakeTimers();
    const worker = browserWorker();
    const results = collectWebKitScreen(worker, 1);
    worker.emit("message", [{ status: "pass" }]);
    worker.emit("exit", 0);
    expect(await results).toEqual([{ status: "pass" }]);
    await vi.runAllTimersAsync();
    expect(worker.terminate).not.toHaveBeenCalled();
  });

  it("fails an incomplete screen even when cleanup stalls", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const worker = browserWorker();
    const rejected = expect(collectWebKitScreen(worker, 2)).rejects.toThrow("after 1 of 2 cases");
    worker.emit("message", [{ status: "pass" }]);
    await vi.advanceTimersByTimeAsync(30_000);
    await rejected;
  });

  it.each([[0, 0], [1, 1]])("rejects a worker exit with %i rows and code %i", async (count, code) => {
    const worker = browserWorker();
    const results = collectWebKitScreen(worker, 1);
    if (count) worker.emit("message", [{ status: "pass" }]);
    worker.emit("exit", code);
    await expect(results).rejects.toThrow("WebKit");
  });

  it("propagates a browser error before the worker finishes", async () => {
    const worker = browserWorker();
    const results = collectWebKitScreen(worker, 1);
    worker.emit("error", new Error("Browser startup failed"));
    await expect(results).rejects.toThrow("Browser startup failed");
  });
});
