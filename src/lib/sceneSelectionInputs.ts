import type { IdentificationResult, VisualFocusBox } from "../types";
import { getSceneChips, sceneObjectBox } from "./resultFacts";
import { getSimpleResultSummary } from "./simpleResultSummary";
import type { SceneObjectInput } from "./promptableSegmentation";

export function sceneSelectionInputs(result: IdentificationResult, focusBox?: VisualFocusBox): SceneObjectInput[] {
  const chips = getSceneChips(result);
  const primary = result.sceneObjects?.find((object) => object.primary && object.rectangle);
  const box = primary ? sceneObjectBox(primary) ?? focusBox : focusBox;
  if (!chips.length && !primary) return [];
  return [
    ...(box ? [{ name: primary?.name ?? getSimpleResultSummary(result).title, category: primary?.category ?? String(result.scanCategory), box, primary: true }] : []),
    ...chips.map((chip) => ({ name: chip.object.name, category: String(chip.object.category), box: chip.box, primary: false })),
  ];
}
