import type { IdentificationResult, SelectedPartReference, VisualFocusBox } from "../types";
import { getSceneChips, sceneObjectBox } from "./resultFacts";
import { getSimpleResultSummary } from "./simpleResultSummary";
import { isUnresolvedPartName, shareTargetCenter } from "./selectedPart";
import type { SceneObjectInput } from "./promptableSegmentation";

export function sceneSelectionInputs(result: IdentificationResult, focusBox?: VisualFocusBox, selected?: SelectedPartReference): SceneObjectInput[] {
  const chips = getSceneChips(selected ? {
    ...result,
    sceneObjects: result.sceneObjects?.map(object => object.primary && object.rectangle ? { ...object, primary: false } : object),
  } : result);
  const primary = result.sceneObjects?.find((object) => object.primary && object.rectangle);
  if (!chips.length && !primary) return [];
  if (selected) {
    // Only the user's rectangle identifies the target. The overview can pick a different part.
    const box = { ...selected.rectangle, confidence: focusBox?.confidence ?? 0.5 };
    const name = getSimpleResultSummary(result, true).title;
    const unresolved = isUnresolvedPartName(result.partName);
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const neighbors = chips.filter(({ object, box: other }) => {
      if (unresolved && (!object.rectangle || shareTargetCenter(box, other))) return false;
      if (other.x === box.x && other.y === box.y && other.width === box.width && other.height === box.height) return false;
      if (object.name.trim().toLowerCase() !== name.toLowerCase()) return true;
      return Boolean(object.rectangle) && (cx < other.x || cy < other.y || cx > other.x + other.width || cy > other.y + other.height);
    });
    return [
      { name, category: result.scanCategory, box, primary: true },
      ...neighbors.map(chip => ({ name: chip.object.name, category: String(chip.object.category), box: chip.box, primary: false })),
    ];
  }
  const box = primary ? sceneObjectBox(primary) ?? focusBox : focusBox;
  return [
    ...(box ? [{ name: primary?.name ?? getSimpleResultSummary(result).title, category: primary?.category ?? String(result.scanCategory), box, primary: true }] : []),
    ...chips.map((chip) => ({ name: chip.object.name, category: String(chip.object.category), box: chip.box, primary: false })),
  ];
}
