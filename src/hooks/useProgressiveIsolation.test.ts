import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setActiveAccount } from "../lib/accountScope";
import { isolateSceneObjects } from "../lib/promptableSegmentation";
import type { IsolatedObject } from "../types";
import { useProgressiveIsolation } from "./useProgressiveIsolation";

vi.mock("../lib/promptableSegmentation", () => ({
  isolateSceneObjects: vi.fn(),
}));

const FRAME_A = "data:image/jpeg;base64,frame-a";
const FRAME_B = "data:image/jpeg;base64,frame-b";
const MASK_A = "data:image/png;base64,mask-a";
const MASK_B = "data:image/png;base64,mask-b";

const alternatorCrop: IsolatedObject = {
  name: "Alternator",
  category: "engine",
  primary: true,
  focusBox: { x: 0.1, y: 0.1, width: 0.35, height: 0.35, confidence: 0.9 },
  isolatedImageBase64: "",
  focusMode: "crop",
};

const bracketCrop: IsolatedObject = {
  name: "Bracket",
  category: "engine",
  primary: false,
  focusBox: { x: 0.55, y: 0.5, width: 0.3, height: 0.3, confidence: 0.7 },
  isolatedImageBase64: "",
  focusMode: "crop",
};

const alternatorMask: IsolatedObject = {
  ...alternatorCrop,
  focusBox: { x: 0.11, y: 0.11, width: 0.33, height: 0.33, confidence: 0.95 },
  isolatedImageBase64: MASK_A,
  focusMode: "mask",
};

const bracketMask: IsolatedObject = {
  ...bracketCrop,
  focusBox: { x: 0.56, y: 0.51, width: 0.28, height: 0.28, confidence: 0.85 },
  isolatedImageBase64: MASK_B,
  focusMode: "mask",
};

describe("useProgressiveIsolation", () => {
  beforeEach(() => {
    vi.mocked(isolateSceneObjects).mockReset();
    setActiveAccount("user-a");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders initial crops immediately and upgrades to cutouts asynchronously", async () => {
    let resolveIsolation!: (value: IsolatedObject[]) => void;
    vi.mocked(isolateSceneObjects).mockImplementation(
      () => new Promise((resolve) => { resolveIsolation = resolve; }),
    );
    const onUpgraded = vi.fn();

    const { result } = renderHook(() =>
      useProgressiveIsolation({
        frameBase64: FRAME_A,
        objects: [alternatorCrop, bracketCrop],
        onUpgraded,
      }),
    );

    // Non-blocking initial state: crop objects are immediately available while isolation runs.
    expect(result.current.objects).toEqual([alternatorCrop, bracketCrop]);
    expect(result.current.status).toBe("isolating");
    expect(isolateSceneObjects).toHaveBeenCalledTimes(1);
    expect(isolateSceneObjects).toHaveBeenCalledWith(
      { imageBase64: FRAME_A, capturedAt: "" },
      [
        { name: "Alternator", category: "engine", box: alternatorCrop.focusBox, primary: true },
        { name: "Bracket", category: "engine", box: bracketCrop.focusBox, primary: false },
      ],
    );

    await act(async () => {
      resolveIsolation([alternatorMask, bracketMask]);
    });

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.objects).toEqual([alternatorMask, bracketMask]);
    expect(onUpgraded).toHaveBeenCalledTimes(1);
    expect(onUpgraded).toHaveBeenCalledWith([alternatorMask, bracketMask]);
  });

  it("stays idle when disabled, missing frame, empty objects, or signed out", () => {
    const disabled = renderHook(() =>
      useProgressiveIsolation({ frameBase64: FRAME_A, objects: [alternatorCrop], enabled: false }),
    );
    expect(disabled.result.current.status).toBe("idle");

    const noFrame = renderHook(() =>
      useProgressiveIsolation({ objects: [alternatorCrop] }),
    );
    expect(noFrame.result.current.status).toBe("idle");

    const empty = renderHook(() =>
      useProgressiveIsolation({ frameBase64: FRAME_A, objects: [] }),
    );
    expect(empty.result.current.status).toBe("idle");

    setActiveAccount(null);
    const signedOut = renderHook(() =>
      useProgressiveIsolation({ frameBase64: FRAME_A, objects: [alternatorCrop] }),
    );
    expect(signedOut.result.current.status).toBe("idle");
    expect(isolateSceneObjects).not.toHaveBeenCalled();
  });

  it("reports ready immediately without re-running when all objects already have masks", () => {
    const { result } = renderHook(() =>
      useProgressiveIsolation({ frameBase64: FRAME_A, objects: [alternatorMask, bracketMask] }),
    );

    expect(result.current.status).toBe("ready");
    expect(result.current.objects).toEqual([alternatorMask, bracketMask]);
    expect(isolateSceneObjects).not.toHaveBeenCalled();
  });

  it("preserves already-masked objects and isolates only crop-only entries", async () => {
    vi.mocked(isolateSceneObjects).mockResolvedValue([bracketMask]);
    const onUpgraded = vi.fn();

    const { result } = renderHook(() =>
      useProgressiveIsolation({
        frameBase64: FRAME_A,
        objects: [alternatorMask, bracketCrop],
        onUpgraded,
      }),
    );

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(isolateSceneObjects).toHaveBeenCalledTimes(1);
    expect(isolateSceneObjects).toHaveBeenCalledWith(
      { imageBase64: FRAME_A, capturedAt: "" },
      [{ name: "Bracket", category: "engine", box: bracketCrop.focusBox, primary: false }],
    );
    expect(result.current.objects).toEqual([alternatorMask, bracketMask]);
    expect(onUpgraded).toHaveBeenCalledWith([alternatorMask, bracketMask]);
  });

  it("dedupes failures per frame+boxes without looping and recovers on explicit retry()", async () => {
    vi.mocked(isolateSceneObjects)
      .mockResolvedValueOnce([alternatorCrop, bracketCrop])
      .mockResolvedValueOnce([alternatorMask, bracketMask]);
    const onUpgraded = vi.fn();

    const { result, rerender } = renderHook(
      ({ objects }: { objects: IsolatedObject[] }) =>
        useProgressiveIsolation({ frameBase64: FRAME_A, objects, onUpgraded }),
      { initialProps: { objects: [alternatorCrop, bracketCrop] } },
    );

    await waitFor(() => expect(result.current.status).toBe("unavailable"));
    expect(onUpgraded).not.toHaveBeenCalled();
    expect(isolateSceneObjects).toHaveBeenCalledTimes(1);

    // Re-rendering with a fresh array reference containing identical boxes must not loop.
    rerender({ objects: [{ ...alternatorCrop }, { ...bracketCrop }] });
    expect(result.current.status).toBe("unavailable");
    expect(isolateSceneObjects).toHaveBeenCalledTimes(1);

    // Explicit retry clears dedupe and upgrades cleanly.
    act(() => {
      result.current.retry();
    });

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(isolateSceneObjects).toHaveBeenCalledTimes(2);
    expect(result.current.objects).toEqual([alternatorMask, bracketMask]);
    expect(onUpgraded).toHaveBeenCalledTimes(1);
  });

  it("does not re-run failed remaining crops after partial upgrade updates parent objects", async () => {
    vi.mocked(isolateSceneObjects).mockResolvedValueOnce([alternatorMask, bracketCrop]);
    const onUpgraded = vi.fn();

    const { result, rerender } = renderHook(
      ({ objects }: { objects: IsolatedObject[] }) =>
        useProgressiveIsolation({ frameBase64: FRAME_A, objects, onUpgraded }),
      { initialProps: { objects: [alternatorCrop, bracketCrop] } },
    );

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(onUpgraded).toHaveBeenCalledTimes(1);
    expect(onUpgraded).toHaveBeenCalledWith([alternatorMask, bracketCrop]);

    // Simulate parent persisting the partial upgrade back into props.
    rerender({ objects: [alternatorMask, bracketCrop] });
    expect(result.current.status).toBe("ready");
    expect(isolateSceneObjects).toHaveBeenCalledTimes(1);
  });

  it("discards stale frame results when frameBase64 changes while in flight", async () => {
    let finishFrameA!: (value: IsolatedObject[]) => void;
    let finishFrameB!: (value: IsolatedObject[]) => void;
    vi.mocked(isolateSceneObjects)
      .mockImplementationOnce(() => new Promise((resolve) => { finishFrameA = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishFrameB = resolve; }));
    const onUpgraded = vi.fn();

    const { result, rerender } = renderHook(
      ({ frameBase64 }: { frameBase64: string }) =>
        useProgressiveIsolation({ frameBase64, objects: [alternatorCrop], onUpgraded }),
      { initialProps: { frameBase64: FRAME_A } },
    );

    expect(result.current.status).toBe("isolating");

    rerender({ frameBase64: FRAME_B });
    expect(isolateSceneObjects).toHaveBeenCalledTimes(2);

    // Late resolution from FRAME_A must be ignored.
    await act(async () => {
      finishFrameA([alternatorMask]);
    });
    expect(onUpgraded).not.toHaveBeenCalled();
    expect(result.current.status).toBe("isolating");

    // Current frame FRAME_B resolves and upgrades cleanly.
    const frameBMask: IsolatedObject = { ...alternatorMask, isolatedImageBase64: MASK_B };
    await act(async () => {
      finishFrameB([frameBMask]);
    });

    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.objects).toEqual([frameBMask]);
    expect(onUpgraded).toHaveBeenCalledTimes(1);
    expect(onUpgraded).toHaveBeenCalledWith([frameBMask]);
  });

  it("discards late results after unmount", async () => {
    let finish!: (value: IsolatedObject[]) => void;
    vi.mocked(isolateSceneObjects).mockImplementation(
      () => new Promise((resolve) => { finish = resolve; }),
    );
    const onUpgraded = vi.fn();

    const { unmount } = renderHook(() =>
      useProgressiveIsolation({ frameBase64: FRAME_A, objects: [alternatorCrop], onUpgraded }),
    );

    unmount();

    await act(async () => {
      finish([alternatorMask]);
    });
    expect(onUpgraded).not.toHaveBeenCalled();
  });

  it("discards late results if the active account scope changes mid-flight", async () => {
    let finish!: (value: IsolatedObject[]) => void;
    vi.mocked(isolateSceneObjects).mockImplementation(
      () => new Promise((resolve) => { finish = resolve; }),
    );
    const onUpgraded = vi.fn();

    const { result } = renderHook(() =>
      useProgressiveIsolation({ frameBase64: FRAME_A, objects: [alternatorCrop], onUpgraded }),
    );

    expect(result.current.status).toBe("isolating");

    // Account switch (even A -> B -> A invalidates generation) mid-flight.
    setActiveAccount("user-b");
    setActiveAccount("user-a");

    await act(async () => {
      finish([alternatorMask]);
    });

    expect(onUpgraded).not.toHaveBeenCalled();
    expect(result.current.objects).toEqual([alternatorCrop]);
  });

  it("handles isolateSceneObjects rejections honestly as unavailable without looping", async () => {
    vi.mocked(isolateSceneObjects)
      .mockRejectedValueOnce(new Error("WASM runtime OOM"))
      .mockResolvedValueOnce([alternatorMask]);
    const onUpgraded = vi.fn();

    const { result, rerender } = renderHook(
      ({ objects }: { objects: IsolatedObject[] }) =>
        useProgressiveIsolation({ frameBase64: FRAME_A, objects, onUpgraded }),
      { initialProps: { objects: [alternatorCrop] } },
    );

    await waitFor(() => expect(result.current.status).toBe("unavailable"));
    expect(result.current.objects).toEqual([alternatorCrop]);
    expect(onUpgraded).not.toHaveBeenCalled();

    rerender({ objects: [{ ...alternatorCrop }] });
    expect(isolateSceneObjects).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.retry();
    });
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.objects).toEqual([alternatorMask]);
    expect(onUpgraded).toHaveBeenCalledTimes(1);
  });
});
