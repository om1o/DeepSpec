import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAccountScope, isAccountScopeCurrent } from "../lib/accountScope";
import { isolateSceneObjects, type SceneObjectInput } from "../lib/promptableSegmentation";
import { validFocusBox } from "../services/visualEvidence";
import type { IsolatedObject, VisualFocusBox } from "../types";

export type ProgressiveIsolationStatus = "idle" | "isolating" | "ready" | "unavailable";

type PendingCropEntry = {
  index: number;
  cropKey: string;
  object: IsolatedObject;
};

type IsolationState = {
  frameBase64: string;
  attemptedCropKeys: string[];
  phase: "ready" | "unavailable";
  upgradedObjects?: IsolatedObject[];
  upgradedFromSignature?: string;
};

type ActiveJobSnapshot = {
  frameBase64: string;
  baseObjects: IsolatedObject[];
  baseInputSignature: string;
  pending: PendingCropEntry[];
};

const EMPTY_OBJECTS: IsolatedObject[] = [];

export function useProgressiveIsolation(params: {
  frameBase64?: string;
  objects?: IsolatedObject[];
  enabled?: boolean;
  onUpgraded?: (objects: IsolatedObject[]) => void;
}): {
  objects: IsolatedObject[];
  status: ProgressiveIsolationStatus;
  retry: () => void;
} {
  const { frameBase64, objects, enabled = true, onUpgraded } = params;
  const inputObjects = objects ?? EMPTY_OBJECTS;
  const [retryNonce, setRetryNonce] = useState(0);
  const [isolation, setIsolation] = useState<IsolationState | null>(null);

  const onUpgradedRef = useRef(onUpgraded);
  useEffect(() => {
    onUpgradedRef.current = onUpgraded;
  }, [onUpgraded]);

  const activeIsolation = isolation && frameBase64 && isolation.frameBase64 === frameBase64 ? isolation : null;
  const attemptedCropKeys = activeIsolation?.attemptedCropKeys;

  const inputSignature = useMemo(
    () => buildObjectsSignature(inputObjects),
    [inputObjects],
  );

  const unattemptedPendingEntries = useMemo<PendingCropEntry[]>(() => {
    const attempted = new Set(attemptedCropKeys ?? []);
    const entries: PendingCropEntry[] = [];
    inputObjects.forEach((object, index) => {
      if (object.focusMode !== "crop" || !validFocusBox(object.focusBox)) {
        return;
      }
      const cropKey = buildCropEntryKey(index, object);
      if (!attempted.has(cropKey)) {
        entries.push({ index, cropKey, object });
      }
    });
    return entries;
  }, [attemptedCropKeys, inputObjects]);

  const hasActiveAccount = Boolean(getAccountScope().userId);
  const hasAnyValidCrops = useMemo(
    () => inputObjects.some((object) => object.focusMode === "crop" && validFocusBox(object.focusBox)),
    [inputObjects],
  );
  const hasAnyMasks = useMemo(
    () => inputObjects.some((object) => object.focusMode === "mask" && Boolean(object.isolatedImageBase64)),
    [inputObjects],
  );

  const shouldRun = Boolean(enabled && hasActiveAccount && frameBase64 && unattemptedPendingEntries.length > 0);
  const runSignature = shouldRun
    ? unattemptedPendingEntries.map((entry) => entry.cropKey).join(";")
    : "";

  const latestJobRef = useRef<ActiveJobSnapshot | null>(null);
  useEffect(() => {
    latestJobRef.current = shouldRun && frameBase64
      ? {
          frameBase64,
          baseObjects: inputObjects,
          baseInputSignature: inputSignature,
          pending: unattemptedPendingEntries,
        }
      : null;
  });

  useEffect(() => {
    if (!frameBase64 || !runSignature) {
      return;
    }
    const job = latestJobRef.current;
    if (!job || job.frameBase64 !== frameBase64 || job.pending.length === 0) {
      return;
    }

    const scope = getAccountScope();
    if (!isAccountScopeCurrent(scope)) {
      return;
    }

    let cancelled = false;
    const attemptedKeys = job.pending.map((entry) => entry.cropKey);
    const sceneInputs: SceneObjectInput[] = job.pending.map(({ object }) => ({
      name: object.name,
      category: String(object.category),
      box: { ...object.focusBox },
      primary: object.primary,
    }));

    void isolateSceneObjects({ imageBase64: job.frameBase64, capturedAt: "" }, sceneInputs)
      .then((refined) => {
        if (cancelled || !isAccountScopeCurrent(scope)) {
          return;
        }

        let upgradedCount = 0;
        const merged = job.baseObjects.map((object) => ({ ...object }));
        job.pending.forEach((entry, inputIndex) => {
          const candidate = refined[inputIndex];
          if (candidate && candidate.focusMode === "mask" && candidate.isolatedImageBase64) {
            merged[entry.index] = {
              ...job.baseObjects[entry.index],
              focusBox: candidate.focusBox,
              isolatedImageBase64: candidate.isolatedImageBase64,
              focusMode: "mask",
            };
            upgradedCount += 1;
          }
        });

        if (upgradedCount > 0) {
          setIsolation((previous) => {
            const priorKeys = previous?.frameBase64 === job.frameBase64 ? previous.attemptedCropKeys : [];
            return {
              frameBase64: job.frameBase64,
              attemptedCropKeys: mergeUniqueKeys(priorKeys, attemptedKeys),
              phase: "ready",
              upgradedObjects: merged,
              upgradedFromSignature: job.baseInputSignature,
            };
          });
          onUpgradedRef.current?.(merged);
          return;
        }

        setIsolation((previous) => {
          const sameFrame = previous?.frameBase64 === job.frameBase64;
          const priorKeys = sameFrame ? previous.attemptedCropKeys : [];
          return {
            frameBase64: job.frameBase64,
            attemptedCropKeys: mergeUniqueKeys(priorKeys, attemptedKeys),
            phase: sameFrame && previous.phase === "ready" ? "ready" : "unavailable",
            upgradedObjects: sameFrame ? previous.upgradedObjects : undefined,
            upgradedFromSignature: sameFrame ? previous.upgradedFromSignature : undefined,
          };
        });
      })
      .catch(() => {
        if (cancelled || !isAccountScopeCurrent(scope)) {
          return;
        }
        setIsolation((previous) => {
          const sameFrame = previous?.frameBase64 === job.frameBase64;
          const priorKeys = sameFrame ? previous.attemptedCropKeys : [];
          return {
            frameBase64: job.frameBase64,
            attemptedCropKeys: mergeUniqueKeys(priorKeys, attemptedKeys),
            phase: sameFrame && previous.phase === "ready" ? "ready" : "unavailable",
            upgradedObjects: sameFrame ? previous.upgradedObjects : undefined,
            upgradedFromSignature: sameFrame ? previous.upgradedFromSignature : undefined,
          };
        });
      });

    return () => {
      cancelled = true;
    };
  }, [frameBase64, runSignature, retryNonce]);

  const retry = useCallback(() => {
    setIsolation(null);
    setRetryNonce((value) => value + 1);
  }, []);

  const resolvedObjects = activeIsolation?.upgradedObjects && activeIsolation.upgradedFromSignature === inputSignature
    ? activeIsolation.upgradedObjects
    : inputObjects;

  let status: ProgressiveIsolationStatus;
  if (!enabled || !frameBase64 || inputObjects.length === 0) {
    status = "idle";
  } else if (shouldRun) {
    status = "isolating";
  } else if (activeIsolation?.phase === "ready" || (!hasAnyValidCrops && hasAnyMasks)) {
    status = "ready";
  } else if (activeIsolation?.phase === "unavailable") {
    status = "unavailable";
  } else {
    status = "idle";
  }

  return useMemo(
    () => ({
      objects: resolvedObjects,
      status,
      retry,
    }),
    [resolvedObjects, status, retry],
  );
}

function buildCropEntryKey(index: number, object: IsolatedObject): string {
  return `${index}|${object.name}|${String(object.category)}|${object.primary ? 1 : 0}|${formatBoxKey(object.focusBox)}`;
}

function buildObjectsSignature(objects: IsolatedObject[]): string {
  return objects
    .map((object, index) => `${index}|${object.name}|${String(object.category)}|${object.primary ? 1 : 0}|${object.focusMode ?? ""}|${object.isolatedImageBase64 ? 1 : 0}|${formatBoxKey(object.focusBox)}`)
    .join(";");
}

function formatBoxKey(box: VisualFocusBox): string {
  const round = (value: number) => (Number.isFinite(value) ? value.toFixed(4) : "nan");
  return `${round(box.x)},${round(box.y)},${round(box.width)},${round(box.height)}`;
}

function mergeUniqueKeys(existing: string[], added: string[]): string[] {
  return Array.from(new Set([...existing, ...added]));
}
