import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { IsolatedPartView } from "./IsolatedPartView";
import { edgeSafeShift, getContainedStageStyle, getFocusLabelPlacement } from "./isolatedPartViewGeometry";
import { deriveIssue } from "../../lib/resultFacts";
import type { IdentificationResult, IsolatedObject, VisualFocusBox } from "../../types";

const frame = "data:image/jpeg;base64,frame";
const cutout = "data:image/png;base64,cutout";
const box: VisualFocusBox = { confidence: 0.9, height: 0.5, width: 0.5, x: 0.2, y: 0.2 };

const sceneObjects: IsolatedObject[] = [
  {
    name: "Xbox Controller",
    category: "unknown",
    primary: true,
    isolatedImageBase64: "data:image/png;base64,a",
    focusBox: { confidence: 0.9, height: 0.4, width: 0.4, x: 0.3, y: 0.3 },
  },
  {
    name: "Wall poster",
    category: "decor",
    primary: false,
    isolatedImageBase64: "data:image/png;base64,b",
    focusBox: { confidence: 0.6, height: 0.3, width: 0.2, x: 0.05, y: 0.1 },
  },
];

async function openViewOptions() {
  const button = screen.getByRole("button", { name: "Photo view options" });
  if (button.getAttribute("aria-expanded") !== "true") {
    await userEvent.click(button);
  }
  return button;
}

function damageResult(regionLabel: string, observation = "Surface rust on the bracket."): IdentificationResult {
  return {
    partName: "Bracket",
    confidence: "medium",
    scanCategory: "engine",
    candidateMatches: [],
    whatItDoes: "Supports the assembly.",
    visibleObservations: ["Surface rust on the bracket."],
    evidenceRegions: [{ label: "Concern", observation, regionLabel }],
    concerns: [],
    safetyTriage: "can_help",
    isSafetyCritical: false,
    nextAction: "Show the other side.",
    needsBetterPhoto: false,
    evidence: [],
    sourceLinks: [],
  };
}

describe("IsolatedPartView", () => {
  it("keeps the Google Lens stage clean without zoom buttons, parts dropdowns, or segmentation jargon", () => {
    const cropOnlyObjects = sceneObjects.map((object) => ({
      ...object,
      focusMode: "crop" as const,
      isolatedImageBase64: "",
    }));
    render(
      <IsolatedPartView
        variant="result"
        frameBase64={frame}
        focusMode="crop"
        label="Engine"
        objects={cropOnlyObjects}
        onCorrectFocus={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Zoom in photo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Zoom out photo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Choose a part" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Crops are not segmentation masks/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Crop only/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reset zoom" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Interactive inspection photo")).toBeInTheDocument();
    expect(screen.getByTestId("ar-stage")).toBeInTheDocument();
  });

  it.each([false, true])(
    "enters area correction cleanly and hides floating controls while editing, puzzle=%s",
    async (puzzle) => {
      render(
        <IsolatedPartView
          variant="result"
          frameBase64={frame}
          focusBox={box}
          focusMode="mask"
          isolatedImageBase64={cutout}
          label="Engine"
          objects={puzzle ? sceneObjects : undefined}
          onCorrectFocus={vi.fn()}
        />,
      );
      if (puzzle) await userEvent.click(screen.getByRole("button", { name: "Select Xbox Controller" }));
      await openViewOptions();
      await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
      expect(screen.getByTestId("focus-area-editor")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Apply area" })).toBeEnabled();
      expect(screen.queryByRole("button", { name: "Reset zoom" })).not.toBeInTheDocument();
      await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByTestId("focus-area-editor")).not.toBeInTheDocument();
      await openViewOptions();
      expect(screen.getByRole("button", { name: "Correct area" })).toBeEnabled();
    },
  );

  it.each([false, true])(
    "can open evidence in Original view with puzzle=%s while keeping Cutout available in the corner pill",
    async (puzzle) => {
      render(
        <IsolatedPartView
          variant="result"
          frameBase64={frame}
          focusBox={box}
          focusMode="mask"
          isolatedImageBase64={cutout}
          label="Engine"
          objects={puzzle ? sceneObjects : undefined}
          initialView="original"
          issue={{ text: "Crack", anchor: box }}
        />,
      );
      await openViewOptions();
      expect(screen.getByRole("button", { name: "Original", exact: true })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByAltText("Captured car part").className).not.toMatch(/blur|brightness|contrast|saturate/);
      expect(screen.queryByTestId("issue-callout")).not.toBeInTheDocument();
      expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
      expect(screen.queryByTestId("lens-object")).not.toBeInTheDocument();
      await openViewOptions();
      await userEvent.click(screen.getByRole("button", { name: "Cutout", exact: true }));
      await openViewOptions();
      expect(screen.getByRole("button", { name: "Cutout", exact: true })).toHaveAttribute("aria-pressed", "true");
      expect(
        puzzle ? screen.getAllByTestId("lens-object").length : screen.getAllByTestId("isolated-part-image").length,
      ).toBeGreaterThan(0);
    },
  );

  it("falls back to the aligned crop when a cutout fails and recovers for a new cutout", () => {
    const props = { variant: "result" as const, frameBase64: frame, focusBox: box, focusMode: "mask" as const, label: "Engine" };
    const { rerender } = render(<IsolatedPartView {...props} isolatedImageBase64={cutout} />);
    fireEvent.error(screen.getByTestId("isolated-part-image"));
    expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("focused-part-label")).toHaveTextContent("Focused");
    expect(screen.getByTestId("focused-part-window")).toHaveStyle({ left: "20%", top: "20%", width: "50%", height: "50%" });

    rerender(<IsolatedPartView {...props} isolatedImageBase64="data:image/png;base64,replacement" />);
    expect(screen.getByTestId("isolated-part-image")).toHaveAttribute("src", "data:image/png;base64,replacement");
    expect(screen.getByTestId("focused-part-label")).toHaveTextContent("Isolated");
  });

  it.each(["mask", "crop", "full_frame"] as const)(
    "opens a photo without geometry as Original even when its mode is %s",
    async (focusMode) => {
      render(
        <IsolatedPartView
          variant="result"
          frameBase64={frame}
          isolatedImageBase64={cutout}
          focusMode={focusMode}
          label="Unplaced engine identity"
        />,
      );
      await openViewOptions();
      expect(screen.getByRole("button", { name: "Original", exact: true })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByTestId("result-focus-frame")).toHaveAttribute("data-focus-mode", "full_frame");
      expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
      expect(screen.queryByTestId("focused-part-window")).not.toBeInTheDocument();
      expect(screen.queryByText("Unplaced engine identity")).not.toBeInTheDocument();
      expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", frame);
      expect(screen.getByAltText("Captured car part").className).not.toMatch(/blur|brightness|contrast|saturate/);
      for (const view of ["Cutout", "Areas"]) {
        await openViewOptions();
        await userEvent.click(screen.getByRole("button", { name: view, exact: true }));
        expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
        expect(screen.queryByTestId("focused-part-window")).not.toBeInTheDocument();
        expect(screen.queryByText("Unplaced engine identity")).not.toBeInTheDocument();
      }
    },
  );

  it("creates a starter box only after explicitly opening correction and does not save it on cancel", async () => {
    const onCorrectFocus = vi.fn();
    render(
      <IsolatedPartView
        variant="result"
        frameBase64={frame}
        focusMode="full_frame"
        label="Unplaced identity"
        onCorrectFocus={onCorrectFocus}
      />,
    );
    expect(screen.queryByTestId("focus-area-editor")).not.toBeInTheDocument();
    expect(screen.queryByTestId("focused-part-window")).not.toBeInTheDocument();
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    expect(screen.getByTestId("focus-area-editor")).toBeInTheDocument();
    expect(screen.getByRole("slider", { name: "Selection x" })).toHaveValue("16");
    expect(onCorrectFocus).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("focus-area-editor")).not.toBeInTheDocument();
    expect(screen.queryByTestId("focused-part-window")).not.toBeInTheDocument();
    expect(screen.queryByText("Unplaced identity")).not.toBeInTheDocument();
    expect(onCorrectFocus).not.toHaveBeenCalled();
  });

  it("shows a real issue annotation on explicit Outline without inventing a main selection", async () => {
    render(
      <IsolatedPartView
        variant="result"
        frameBase64={frame}
        focusMode="full_frame"
        label="Unplaced identity"
        issue={{ text: "Surface rust", anchor: box }}
      />,
    );
    expect(screen.queryByTestId("issue-callout")).not.toBeInTheDocument();
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Areas", exact: true }));
    expect(screen.getByTestId("issue-callout")).toHaveTextContent("Surface rust");
    expect(screen.getByTestId("approximate-issue-area")).toHaveStyle({ left: "20%", top: "20%", width: "50%", height: "50%" });
    expect(screen.queryByTestId("focused-part-window")).not.toBeInTheDocument();
    expect(screen.queryByText("Unplaced identity")).not.toBeInTheDocument();
  });

  it("retains the correction callback and source box captured when the single-photo editor opened", async () => {
    const originalCorrection = vi.fn();
    const replacementCorrection = vi.fn();
    const props = { variant: "result" as const, frameBase64: frame, focusMode: "crop" as const, label: "Engine" };
    const { rerender } = render(<IsolatedPartView {...props} focusBox={box} onCorrectFocus={originalCorrection} />);
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    rerender(<IsolatedPartView {...props} focusBox={{ ...box, x: 0.4 }} onCorrectFocus={replacementCorrection} />);
    expect(screen.getByRole("slider", { name: "Selection x" })).toHaveValue("20");
    await userEvent.click(screen.getByRole("button", { name: "Apply area" }));
    expect(originalCorrection).toHaveBeenCalledExactlyOnceWith({ ...box, confidence: 0 }, null);
    expect(replacementCorrection).not.toHaveBeenCalled();
  });

  it("Tier A renders the real cutout over a blurred frame", () => {
    render(
      <IsolatedPartView
        variant="scanner"
        frameBase64={frame}
        isolatedImageBase64={cutout}
        focusBox={box}
        focusMode="mask"
        label="Engine"
      />,
    );
    expect(screen.getByTestId("focused-part-overlay")).toHaveAttribute("data-focus-mode", "mask");
    expect(screen.getByTestId("isolated-part-image")).toHaveAttribute("src", cutout);
    expect(screen.getByTestId("focused-part-window")).toBeInTheDocument();
    expect(screen.getByAltText("Reviewed scan photo").className).toContain("blur-[14px]");
  });

  it("Tier B (crop) shows a focused window and no transparent cutout", () => {
    render(
      <IsolatedPartView variant="scanner" frameBase64={frame} focusBox={box} focusMode="crop" label="Engine" />,
    );
    expect(screen.getByTestId("focused-part-overlay")).toHaveAttribute("data-focus-mode", "crop");
    expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("focused-part-window")).toBeInTheDocument();
    expect(screen.getByAltText("Reviewed scan photo").className).toContain("blur-[14px]");
  });

  it("Tier C (full frame) shows a sharp frame and no cutout", () => {
    render(<IsolatedPartView variant="result" frameBase64={frame} focusMode="full_frame" label="Engine" />);
    expect(screen.getByTestId("result-focus-frame")).toHaveAttribute("data-focus-mode", "full_frame");
    expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
    expect(screen.getByAltText("Captured car part").className).not.toContain("blur-[14px]");
  });

  it("renders exactly one issue callout, and only when an anchored issue is present", () => {
    const { rerender } = render(
      <IsolatedPartView
        variant="scanner"
        frameBase64={frame}
        focusBox={box}
        focusMode="crop"
        label="Engine"
        issue={{ text: "Cracked housing", anchor: box }}
      />,
    );
    expect(screen.getAllByTestId("issue-callout")).toHaveLength(1);
    expect(screen.getByTestId("issue-callout")).toHaveTextContent("Cracked housing");

    rerender(
      <IsolatedPartView variant="scanner" frameBase64={frame} focusBox={box} focusMode="crop" label="Engine" issue={null} />,
    );
    expect(screen.queryByTestId("issue-callout")).not.toBeInTheDocument();
  });

  it.each([false, true])(
    "shows a supported concern as a visibly approximate area rather than a point, puzzle=%s",
    (puzzle) => {
      const issue = deriveIssue(damageResult("right side"));
      render(
        <IsolatedPartView
          variant="result"
          frameBase64={frame}
          focusBox={box}
          focusMode="mask"
          isolatedImageBase64={cutout}
          label="Bracket"
          objects={puzzle ? sceneObjects : undefined}
          issue={issue}
        />,
      );
      const area = screen.getByTestId("approximate-issue-area");
      expect(area).toHaveClass("border-dashed");
      expect(area).toHaveAccessibleName("Approximate evidence area");
      expect(area).toHaveStyle({ top: "0%", height: "100%" });
      expect(parseFloat(area.style.left)).toBeCloseTo(200 / 3);
      expect(parseFloat(area.style.width)).toBeCloseTo(100 / 3);
      expect(screen.getByText("Approximate area — not an exact damage boundary")).toBeInTheDocument();
      expect(screen.getByTestId("issue-callout")).toHaveTextContent("Surface rust on the bracket.");
    },
  );

  it.each([
    { region: "lower right", text: "Oil stain around the hose." },
    { region: "Scanned area", text: "Surface rust on the bracket." },
    { region: "upper left or lower right", text: "Surface rust on the bracket." },
  ])("keeps an unmatched or unlocated observation off the photo: $region / $text", ({ region, text }) => {
    const issue = deriveIssue(damageResult(region, text));
    expect(issue?.text).toBe("Surface rust on the bracket.");
    expect(issue?.anchor).toBeNull();
    render(<IsolatedPartView variant="result" frameBase64={frame} focusBox={box} focusMode="crop" label="Bracket" issue={issue} />);
    expect(screen.queryByTestId("approximate-issue-area")).not.toBeInTheDocument();
    expect(screen.queryByTestId("issue-callout")).not.toBeInTheDocument();
  });

  it("keeps Original clean, removes first-photo issue geometry on a secondary photo and restores only the supplied original evidence", async () => {
    const issue = deriveIssue(damageResult("upper left"));
    const original = <IsolatedPartView variant="result" frameBase64={frame} focusBox={box} focusMode="crop" label="Bracket" issue={issue} />;
    const { rerender } = render(original);
    expect(screen.getByTestId("approximate-issue-area")).toBeInTheDocument();
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Original", exact: true }));
    expect(screen.queryByTestId("approximate-issue-area")).not.toBeInTheDocument();
    expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", frame);
    expect(screen.getByAltText("Captured car part").className).not.toMatch(/blur|brightness|contrast|saturate/);
    rerender(<IsolatedPartView variant="result" frameBase64="data:image/jpeg;base64,secondary" focusMode="full_frame" label="Bracket" issue={null} />);
    expect(screen.queryByTestId("approximate-issue-area")).not.toBeInTheDocument();
    expect(screen.queryByTestId("issue-callout")).not.toBeInTheDocument();
    expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", "data:image/jpeg;base64,secondary");
    expect(screen.getByAltText("Captured car part").className).not.toMatch(/blur|brightness|contrast|saturate/);
    rerender(original);
    expect(screen.getByTestId("issue-callout")).toHaveTextContent("Surface rust on the bracket.");
  });

  it("preserves source appearance in the cutout, crop and full-frame fallback", () => {
    const props = { variant: "result" as const, frameBase64: frame, focusBox: box, label: "Bracket" };
    const { rerender } = render(<IsolatedPartView {...props} focusMode="mask" isolatedImageBase64={cutout} />);
    expect(screen.getByTestId("isolated-part-image")).toHaveAttribute("src", cutout);
    expect(screen.getByTestId("isolated-part-image").className).not.toMatch(/brightness|contrast|saturate/);
    rerender(<IsolatedPartView {...props} focusMode="crop" />);
    expect(screen.getByTestId("focused-part-crop")).toHaveAttribute("src", frame);
    expect(screen.getByTestId("focused-part-crop").className).not.toMatch(/brightness|contrast|saturate/);
    rerender(<IsolatedPartView variant="result" frameBase64={frame} focusMode="full_frame" label="Bracket" />);
    expect(screen.getByAltText("Captured car part").className).not.toMatch(/brightness|contrast|saturate/);
  });

  it("shows overview cutouts and the selected secondary cutout with original color and full opacity", async () => {
    render(<IsolatedPartView variant="result" frameBase64={frame} focusMode="mask" label="Controller" objects={sceneObjects} />);
    for (const object of sceneObjects) {
      const image = screen.getByAltText(`Isolated ${object.name}`);
      expect(image).toHaveAttribute("src", object.isolatedImageBase64);
      expect(image.className).not.toMatch(/brightness|contrast|saturate/);
      expect(image).toHaveStyle({ opacity: "1" });
    }
    await userEvent.click(screen.getByRole("button", { name: "Select Wall poster" }));
    expect(screen.getByAltText("Isolated Wall poster")).toHaveStyle({ opacity: "1" });
    expect(screen.getByAltText("Isolated Wall poster").className).not.toMatch(/brightness|contrast|saturate/);
  });

  it("a busy scene labels other objects and softens (not hard-blurs) the background", () => {
    const sceneChips = [
      {
        object: { name: "Band poster", category: "poster", regionLabel: "upper left", primary: false },
        box: { confidence: 0.5, height: 0.3, width: 0.3, x: 0.05, y: 0.05 },
      },
    ];
    render(
      <IsolatedPartView
        variant="scanner"
        frameBase64={frame}
        isolatedImageBase64={cutout}
        focusBox={box}
        focusMode="mask"
        label="Engine"
        sceneChips={sceneChips}
      />,
    );
    expect(screen.getByTestId("isolated-part-image")).toHaveAttribute("src", cutout);
    expect(screen.getByTestId("scene-chip")).toHaveTextContent("Band poster");
    expect(screen.getByAltText("Reviewed scan photo").className).not.toContain("blur-[14px]");
  });

  it("draws no scene chips for a single object", () => {
    render(<IsolatedPartView variant="scanner" frameBase64={frame} focusBox={box} focusMode="crop" label="Engine" />);
    expect(screen.queryByTestId("scene-chip")).not.toBeInTheDocument();
  });

  it("renders glowing numbered Lens dots in overview and promotes ONE crisp tag on selection", async () => {
    render(<IsolatedPartView variant="scanner" frameBase64={frame} focusMode="mask" label="Xbox Controller" objects={sceneObjects} />);
    expect(screen.getByTestId("focused-part-overlay")).toHaveAttribute("data-lens", "multi");
    expect(screen.getAllByTestId("lens-object")).toHaveLength(2);
    const dots = screen.getAllByTestId("lens-dot");
    expect(dots).toHaveLength(2);
    expect(dots[0]).toHaveTextContent("1");
    expect(dots[1]).toHaveTextContent("2");
    expect(screen.queryByTestId("lens-focused-label")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Focus Xbox Controller" }));
    expect(screen.getByTestId("lens-focused-label")).toHaveTextContent("Xbox Controller");
    expect(screen.getByTestId("lens-focused-label")).toHaveTextContent("Isolated");
    // Only the unselected part still displays its numbered dot
    expect(screen.getAllByTestId("lens-dot")).toHaveLength(1);
  });

  it("separates numbered dots when multiple parts share the same center so markers never collide", () => {
    const overlapping = Array.from({ length: 4 }, (_, index) => ({
      ...sceneObjects[0],
      name: `Engine part ${index + 1}`,
      primary: index === 0,
    }));
    render(<IsolatedPartView variant="result" frameBase64={frame} focusMode="crop" label="Engine" objects={overlapping} />);
    const dotWrappers = screen.getAllByTestId("lens-dot").map((dot) => dot.parentElement!);
    const coords = new Set(dotWrappers.map((el) => `${el.style.left},${el.style.top}`));
    expect(coords.size).toBe(4);
  });

  it("shows the untouched original without masks, outlines, scene labels, or issue callouts", async () => {
    render(
      <IsolatedPartView
        variant="result"
        frameBase64={frame}
        focusBox={box}
        focusMode="mask"
        isolatedImageBase64={cutout}
        label="Engine"
        issue={{ text: "Crack", anchor: box }}
      />,
    );
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Original", exact: true }));
    await openViewOptions();
    expect(screen.getByRole("button", { name: "Original", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByAltText("Captured car part")).toHaveAttribute("src", frame);
    expect(screen.getByAltText("Captured car part").className).not.toMatch(/blur|brightness|contrast|saturate/);
    expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
    expect(screen.queryByTestId("focused-part-window")).not.toBeInTheDocument();
    expect(screen.queryByTestId("issue-callout")).not.toBeInTheDocument();
  });

  it("shows an outline on the unchanged source and restores the cutout when requested", async () => {
    render(<IsolatedPartView variant="result" frameBase64={frame} focusBox={box} focusMode="mask" isolatedImageBase64={cutout} label="Engine" />);
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Areas", exact: true }));
    expect(screen.getByTestId("focused-part-window")).toHaveStyle({ left: "20%", top: "20%" });
    expect(screen.getByAltText("Captured car part").className).not.toMatch(/blur|brightness|contrast/);
    expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Cutout", exact: true }));
    expect(screen.getByTestId("isolated-part-image")).toHaveAttribute("src", cutout);
  });

  it("renders a clean Focused tag for a crop fallback and omits correction without its callback", () => {
    render(<IsolatedPartView variant="result" frameBase64={frame} focusBox={box} focusMode="crop" label="Engine" />);
    expect(screen.getByTestId("focused-part-label")).toHaveTextContent("Focused");
    expect(screen.getByTestId("focused-part-label")).not.toHaveTextContent(/Crop only/i);
    expect(screen.queryByRole("button", { name: "Correct area" })).not.toBeInTheDocument();
  });

  it("applies a bounded keyboard-adjustable correction only on explicit confirmation", async () => {
    const onCorrectFocus = vi.fn();
    render(
      <IsolatedPartView
        variant="result"
        frameBase64={frame}
        focusBox={box}
        focusMode="mask"
        isolatedImageBase64={cutout}
        label="Engine"
        onCorrectFocus={onCorrectFocus}
      />,
    );
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    expect(screen.queryByTestId("isolated-part-image")).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("slider", { name: "Selection x" }), { target: { value: "40" } });
    fireEvent.change(screen.getByRole("slider", { name: "Selection width" }), { target: { value: "60" } });
    expect(onCorrectFocus).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Apply area" }));
    expect(onCorrectFocus).toHaveBeenCalledExactlyOnceWith({ ...box, x: 0.4, width: 0.6, confidence: 0 }, null);
    await openViewOptions();
    expect(screen.getByRole("button", { name: "Areas", exact: true })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByTestId("focus-area-editor")).not.toBeInTheDocument();
  });

  it("cancels an edit without changing parent evidence", async () => {
    const onCorrectFocus = vi.fn();
    render(<IsolatedPartView variant="result" frameBase64={frame} focusBox={box} focusMode="crop" label="Engine" onCorrectFocus={onCorrectFocus} />);
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    fireEvent.change(screen.getByRole("slider", { name: "Selection y" }), { target: { value: "30" } });
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCorrectFocus).not.toHaveBeenCalled();
    expect(screen.getByTestId("focused-part-window")).toHaveStyle({ top: "20%" });
  });

  it("normalizes a reversed pointer drag against the photo stage rather than the viewport", async () => {
    const onCorrectFocus = vi.fn();
    render(<IsolatedPartView variant="result" frameBase64={frame} focusBox={box} focusMode="crop" label="Engine" onCorrectFocus={onCorrectFocus} />);
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    const surface = screen.getByTestId("focus-area-editor");
    vi.spyOn(surface, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 200,
      width: 400,
      height: 200,
      right: 500,
      bottom: 400,
      x: 100,
      y: 200,
      toJSON: () => ({}),
    });
    const pointer = (type: string, x: number, y: number) => {
      const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y });
      Object.defineProperty(event, "pointerId", { value: 1 });
      fireEvent(surface, event);
    };
    pointer("pointerdown", 420, 360);
    pointer("pointermove", 180, 240);
    pointer("pointerup", 180, 240);
    await userEvent.click(screen.getByRole("button", { name: "Apply area" }));
    const [corrected, index] = onCorrectFocus.mock.calls[0];
    expect(index).toBeNull();
    expect(corrected.x).toBeCloseTo(0.2);
    expect(corrected.y).toBeCloseTo(0.2);
    expect(corrected.width).toBeCloseTo(0.6);
    expect(corrected.height).toBeCloseTo(0.6);
  });

  it("keeps puzzle selection while switching views and corrects the selected ordered object", async () => {
    const onCorrectFocus = vi.fn();
    render(
      <IsolatedPartView
        variant="result"
        frameBase64={frame}
        focusMode="mask"
        label="Controller"
        objects={[sceneObjects[1], sceneObjects[0]]}
        onCorrectFocus={onCorrectFocus}
      />,
    );
    await openViewOptions();
    expect(screen.getByRole("button", { name: "Correct area" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Select Wall poster" }));
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Original", exact: true }));
    expect(screen.queryByTestId("lens-object")).not.toBeInTheDocument();
    expect(screen.queryByTestId("lens-focused-frame")).not.toBeInTheDocument();
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Areas", exact: true }));
    expect(screen.getByRole("button", { name: "Select Wall poster" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByAltText("Isolated Wall poster")).not.toBeInTheDocument();
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    fireEvent.change(screen.getByRole("slider", { name: "Selection x" }), { target: { value: "10" } });
    await userEvent.click(screen.getByRole("button", { name: "Apply area" }));
    expect(onCorrectFocus).toHaveBeenCalledExactlyOnceWith({ ...sceneObjects[1].focusBox, x: 0.1, confidence: 0 }, 1);
  });

  it("retains controlled multi-object taps and falls back to a crisp spotlight crop when a secondary mask fails", async () => {
    const onFocusObject = vi.fn();
    render(
      <IsolatedPartView
        variant="scanner"
        frameBase64={frame}
        focusMode="mask"
        label="Controller"
        objects={sceneObjects}
        focusedObjectIndex={1}
        onFocusObject={onFocusObject}
      />,
    );
    fireEvent.error(screen.getByAltText("Isolated Wall poster"));
    expect(screen.queryByAltText("Isolated Wall poster")).not.toBeInTheDocument();
    expect(screen.getByTestId("lens-focused-label")).toHaveTextContent("Focused");
    expect(screen.getByTestId("lens-focused-crop")).toHaveAttribute("src", frame);
    await userEvent.click(screen.getByRole("button", { name: "Select Xbox Controller" }));
    expect(onFocusObject).toHaveBeenCalledWith(0);
    await userEvent.click(screen.getByRole("button", { name: "Show all objects" }));
    expect(onFocusObject).toHaveBeenCalledWith(null);
  });

  it("does not carry an unfinished correction into a different photo", async () => {
    const onCorrectFocus = vi.fn();
    const props = { variant: "result" as const, focusBox: box, focusMode: "crop" as const, label: "Engine", onCorrectFocus };
    const { rerender } = render(<IsolatedPartView {...props} frameBase64={frame} />);
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    rerender(<IsolatedPartView {...props} frameBase64="data:image/jpeg;base64,new-photo" />);
    expect(screen.queryByTestId("focus-area-editor")).not.toBeInTheDocument();
    rerender(<IsolatedPartView {...props} frameBase64={frame} />);
    expect(screen.queryByTestId("focus-area-editor")).not.toBeInTheDocument();
    expect(onCorrectFocus).not.toHaveBeenCalled();
  });

  it("keeps corrected puzzle components selectable without reusing stale cutout bytes", async () => {
    const objects = sceneObjects.map((object) => ({
      ...object,
      focusMode: "crop" as const,
      isolatedImageBase64: "data:image/png;base64,stale",
      correctedAt: "2026-11-05T00:00:00Z",
    }));
    render(<IsolatedPartView variant="result" frameBase64={frame} focusMode="crop" label="Controller" objects={objects} />);
    expect(screen.getAllByTestId("lens-object")).toHaveLength(2);
    expect(screen.queryByAltText("Isolated Xbox Controller")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Select Xbox Controller" }));
    expect(screen.getByTestId("lens-focused-label")).toHaveTextContent("Focused");
    expect(screen.getByTestId("lens-focused-crop")).toHaveAttribute("src", frame);
  });

  it("handles mixed cutouts and crops cleanly while keeping coordinates and area correction intact", async () => {
    const onCorrectFocus = vi.fn();
    const objects = [sceneObjects[0], { ...sceneObjects[1], focusMode: "crop" as const, isolatedImageBase64: "" }];
    render(
      <IsolatedPartView
        variant="result"
        frameBase64={frame}
        focusMode="mask"
        label="Controller"
        objects={objects}
        onCorrectFocus={onCorrectFocus}
      />,
    );
    expect(screen.getByTestId("result-focus-frame")).toHaveAttribute("data-focus-mode", "mixed");
    expect(screen.getAllByTestId("lens-object")).toHaveLength(2);
    expect(screen.getByAltText("Isolated Xbox Controller")).toHaveAttribute("src", objects[0].isolatedImageBase64);
    expect(screen.queryByAltText("Isolated Wall poster")).not.toBeInTheDocument();
    const crop = screen.getByRole("button", { name: "Select Wall poster" });
    expect(crop).toHaveStyle({ left: "5%", top: "10%", width: "20%", height: "30%" });
    await userEvent.click(crop);
    expect(screen.getByTestId("lens-focused-label")).toHaveTextContent("Wall poster");
    expect(screen.getByTestId("lens-focused-label")).toHaveTextContent("Focused");
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    fireEvent.change(screen.getByRole("slider", { name: "Selection x" }), { target: { value: "10" } });
    await userEvent.click(screen.getByRole("button", { name: "Apply area" }));
    expect(onCorrectFocus).toHaveBeenCalledExactlyOnceWith({ ...objects[1].focusBox, x: 0.1, confidence: 0 }, 1);
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Original", exact: true }));
    expect(screen.queryByTestId("lens-object")).not.toBeInTheDocument();
    expect(screen.queryByTestId("lens-focused-frame")).not.toBeInTheDocument();
    expect(screen.getByAltText("Captured car part").className).not.toMatch(/blur|brightness|contrast|saturate/);
  });

  it("keeps an open puzzle correction bound to its original callback, index and box after an object reorder", async () => {
    const originalCorrection = vi.fn();
    const replacementCorrection = vi.fn();
    const objects = sceneObjects.map((object) => ({ ...object, primary: false }));
    const props = { variant: "result" as const, frameBase64: frame, focusMode: "mask" as const, label: "Parts" };
    const { rerender } = render(<IsolatedPartView {...props} objects={objects} onCorrectFocus={originalCorrection} />);
    await userEvent.click(screen.getByRole("button", { name: "Select Wall poster" }));
    await openViewOptions();
    await userEvent.click(screen.getByRole("button", { name: "Correct area" }));
    rerender(<IsolatedPartView {...props} objects={[objects[1], objects[0]]} onCorrectFocus={replacementCorrection} />);
    expect(screen.getByRole("slider", { name: "Selection x" })).toHaveValue("5");
    await userEvent.click(screen.getByRole("button", { name: "Apply area" }));
    expect(originalCorrection).toHaveBeenCalledExactlyOnceWith({ ...objects[1].focusBox, confidence: 0 }, 1);
    expect(replacementCorrection).not.toHaveBeenCalled();
  });

  it("shows a quiet non-blocking indicator while background cutouts are refining", () => {
    render(
      <IsolatedPartView
        variant="result"
        frameBase64={frame}
        focusMode="crop"
        label="Controller"
        objects={sceneObjects.map((o) => ({ ...o, focusMode: "crop" as const, isolatedImageBase64: "" }))}
        isIsolating
      />,
    );
    expect(screen.getByText("Refining cutouts")).toBeInTheDocument();
  });
});

describe("getContainedStageStyle (AR stage letterbox math)", () => {
  it("fills the container until the frame aspect + size are known (jsdom + first paint)", () => {
    expect(getContainedStageStyle(null, null)).toEqual({ position: "absolute", inset: 0 });
    expect(getContainedStageStyle({ width: 100, height: 100 }, null)).toEqual({ position: "absolute", inset: 0 });
    expect(getContainedStageStyle({ width: 0, height: 100 }, 1.5)).toEqual({ position: "absolute", inset: 0 });
  });

  it("letterboxes top/bottom for a landscape frame in a taller viewport", () => {
    expect(getContainedStageStyle({ width: 400, height: 800 }, 2)).toEqual({
      position: "relative",
      width: "400px",
      height: "200px",
    });
  });

  it("letterboxes left/right for a portrait frame in a wider viewport", () => {
    expect(getContainedStageStyle({ width: 800, height: 400 }, 0.5)).toEqual({
      position: "relative",
      width: "200px",
      height: "400px",
    });
  });

  it("fills exactly (no bars) when the frame aspect matches the viewport", () => {
    expect(getContainedStageStyle({ width: 600, height: 400 }, 1.5)).toEqual({
      position: "relative",
      width: "600px",
      height: "400px",
    });
  });
});

describe("edge-safe label placement (labels stay inside the overflow-hidden stage)", () => {
  const b = (x: number, y: number, width: number, height: number): VisualFocusBox => ({ x, y, width, height, confidence: 1 });

  it("shifts a label by its anchor fraction: flush-left at the left edge, centred mid-stage, flush-right at the right", () => {
    expect(edgeSafeShift(0)).toBe("0%");
    expect(edgeSafeShift(0.5)).toBe("-50%");
    expect(edgeSafeShift(1)).toBe("-100%");
    expect(edgeSafeShift(-0.2)).toBe("0%");
    expect(edgeSafeShift(1.3)).toBe("-100%");
  });

  it("hangs the focus label from the box edge with more stage beside it", () => {
    expect(getFocusLabelPlacement(b(0.58, 0.45, 0.22, 0.2))).toMatchObject({ right: 10 });
    expect(getFocusLabelPlacement(b(0.1, 0.45, 0.22, 0.2))).toMatchObject({ left: 10 });
  });

  it("caps the focus label to the room on its side, as % of the focus frame's width", () => {
    expect(getFocusLabelPlacement(b(0.45, 0.5, 0.1, 0.1)).maxWidth).toBe("min(300px, calc(550.00% - 18px))");
  });

  it("puts the label above the box, or below when the box hugs the top", () => {
    expect(getFocusLabelPlacement(b(0.2, 0.4, 0.2, 0.2))).toMatchObject({ bottom: "calc(100% + 10px)" });
    expect(getFocusLabelPlacement(b(0.2, 0.05, 0.2, 0.2))).toMatchObject({ top: "calc(100% + 10px)" });
  });
});

describe("photo view options popover", () => {
  it("hides Original, Areas, Cutout, and Correct area until Photo view options is clicked", async () => {
    render(
      <IsolatedPartView
        variant="result"
        frameBase64={frame}
        focusBox={box}
        focusMode="mask"
        isolatedImageBase64={cutout}
        label="Bracket"
        onCorrectFocus={vi.fn()}
      />
    );

    const trigger = screen.getByRole("button", { name: "Photo view options" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: "Original", exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Areas", exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cutout", exact: true })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Correct area" })).not.toBeInTheDocument();

    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("button", { name: "Original", exact: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Areas", exact: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cutout", exact: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Correct area" })).toBeInTheDocument();
  });
});
