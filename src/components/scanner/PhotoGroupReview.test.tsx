import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ScanPhoto } from "../../types";
import type { RequestedEvidenceGuide } from "../../types/inspectionComparison";
import { PhotoGroupReview } from "./PhotoGroupReview";

const photos: ScanPhoto[] = ["overview", "close_up", "marking", "mounting"].map((label, index) => ({
  id: `photo-${index}`, label: label as ScanPhoto["label"], capturedAt: "2026-11-05T00:00:00Z", imageBase64: `data:image/jpeg;base64,photo${index}`,
}));
const callbacks = () => ({ onChange: vi.fn(), onRelationshipChange: vi.fn(), onAdd: vi.fn(), onAnalyze: vi.fn(), onClose: vi.fn(), onDiscard: vi.fn() });
const guide: RequestedEvidenceGuide = { version: 1, kind: "marking", request: "Photograph the stamped number beside the lower bolt.", purpose: "A readable marking may distinguish the two candidate housings.", photoIds: ["earlier-photo"] };

describe("PhotoGroupReview", () => {
  it("shows the car attached to the draft before analysis without exposing private details in the summary", () => {
    const context = { year: "1991", make: "Toyota", model: "Camry", vin: "1HGCM82633A004352", notes: "PRIVATE", customerName: "PRIVATE" };
    const { rerender } = render(<PhotoGroupReview photos={[photos[0]]} allowPartSelection vehicleContext={context} busy={false} message={null} {...callbacks()} />);
    const summary = screen.getByText("1991 Toyota Camry").closest("summary");
    expect(summary).toBeVisible();
    expect(summary).not.toHaveTextContent(/1HGCM|PRIVATE|confirmed/i);
    rerender(<PhotoGroupReview photos={photos} allowPartSelection photoRelationship="independent" vehicleContext={context} busy={false} message={null} {...callbacks()} />);
    expect(screen.getByText("1991 Toyota Camry").closest("summary")).toHaveTextContent(/Photo 1/);
  });

  it("places both choices with the single upload and restores keyboard focus on cancel", async () => {
    const actions = callbacks();
    render(<PhotoGroupReview photos={[photos[0]]} allowPartSelection busy={false} message={null} {...actions} />);
    const main = within(screen.getByRole("article"));
    const choose = main.getByRole("button", { name: "Choose a part" });
    expect(main.getByRole("button", { name: "Analyze 1 photo" })).toBeEnabled();
    expect(screen.getByText(/Extra views are optional/)).toBeInTheDocument();
    expect(screen.getByText(/vehicle details before confirming fit/i)).toBeInTheDocument();
    await userEvent.click(choose);
    const slider = screen.getByRole("slider", { name: "Selection x" });
    expect(slider).toHaveFocus();
    await userEvent.tab({ shift: true });
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.tab();
    expect(slider).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("button", { name: "Choose a part" })).toHaveFocus());
    expect(actions.onAnalyze).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Analyze 1 photo" }));
    expect(actions.onAnalyze).toHaveBeenCalledExactlyOnceWith();
  });

  it("lets the driver mark a part on the original before sending any photos", async () => {
    const actions = callbacks();
    const { rerender } = render(<PhotoGroupReview photos={photos} allowPartSelection busy={false} message={null} {...actions} />);
    await userEvent.click(screen.getByRole("button", { name: "Choose a part" }));
    expect(screen.getByRole("img", { name: "Choose a part in photo 1" })).toHaveAttribute("src", photos[0].imageBase64);
    expect(screen.queryByRole("button", { name: "Analyze 4 photos" })).not.toBeInTheDocument();
    expect(actions.onAnalyze).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(actions.onAnalyze).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Choose a part" }));
    fireEvent.change(screen.getByRole("slider", { name: "Selection x" }), { target: { value: "10" } });
    await userEvent.click(screen.getByRole("button", { name: "Analyze selected part" }));
    expect(actions.onAnalyze).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ x: 0.1, confidence: 0 }));
    expect(actions.onChange).not.toHaveBeenCalled();
    rerender(<PhotoGroupReview photos={[photos[1]]} allowPartSelection busy={false} message={null} {...actions} />);
    expect(screen.queryByRole("button", { name: "Analyze selected part" })).not.toBeInTheDocument();
  });

  it("shows the exact AI request separately from the reference and waits for explicit analysis", async () => {
    const actions = callbacks();
    render(<PhotoGroupReview photos={[photos[0]]} requestedEvidence={guide} busy={false} message={null}
      referenceNode={<img src="data:image/png;base64,earlier" alt="Selected earlier original" />} {...actions} />);
    expect(screen.getByRole("region", { name: "AI-suggested next photo" })).toHaveTextContent(guide.request);
    expect(screen.getByText(guide.purpose)).toBeInTheDocument();
    expect(screen.getByText(/Collecting a photo does not mean the request has been resolved/)).toBeInTheDocument();
    expect(screen.getByText(/Only your new photos will be analyzed/)).toBeInTheDocument();
    expect(screen.getByText("Label each new photo and state whether the photos belong together.")).toBeInTheDocument();
    expect(screen.queryByText(/start with an overview/)).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Selected earlier original" })).toBeInTheDocument();
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Choose a part" })).not.toBeInTheDocument();
    expect(actions.onAnalyze).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Keep draft and close" }));
    expect(actions.onClose).toHaveBeenCalledTimes(1);
    expect(actions.onAnalyze).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Analyze 1 photo" }));
    expect(actions.onAnalyze).toHaveBeenCalledTimes(1);
  });

  it("keeps the guide visible during a failed save and never interprets its text as markup", () => {
    const request = { ...guide, request: "<img src=x onerror=alert(1)> Read the label." };
    const { rerender } = render(<PhotoGroupReview photos={[photos[0]]} requestedEvidence={request} busy message="Saving photos…" {...callbacks()} />);
    expect(screen.getByText(request.request)).toBeInTheDocument();
    expect(screen.getAllByRole("img")).toHaveLength(1);
    rerender(<PhotoGroupReview photos={[photos[0]]} requestedEvidence={request} busy={false} message="Save failed; draft kept." {...callbacks()} />);
    expect(screen.getByText(request.request)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Save failed; draft kept.");
  });

  it("does not invent an AI request for an ordinary dated capture", () => {
    render(<PhotoGroupReview photos={[photos[0]]} busy={false} message={null} {...callbacks()} />);
    expect(screen.queryByRole("region", { name: "AI-suggested next photo" })).not.toBeInTheDocument();
  });

  it("leaves a legacy group unconfirmed and changes its relationship without changing photos or running AI", async () => {
    const actions = callbacks();
    const { rerender } = render(<PhotoGroupReview photos={photos} busy={false} message={null} {...actions} />);
    expect(screen.getByRole("combobox", { name: "Photo relationship" })).toHaveValue("unknown");
    expect(screen.getByText(/Relationship unknown/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Photo relationship" }), "independent");
    expect(actions.onRelationshipChange).toHaveBeenCalledExactlyOnceWith("independent");
    expect(actions.onChange).not.toHaveBeenCalled();
    expect(actions.onAnalyze).not.toHaveBeenCalled();
    rerender(<PhotoGroupReview photos={photos} photoRelationship="independent" busy={false} message={null} {...actions} />);
    expect(screen.getByText(/Independent examples — do not assume/)).toBeInTheDocument();
    expect(screen.getByText(/main identification, selected area and supplied car details or complaint apply to Photo 1/)).toBeInTheDocument();
    rerender(<PhotoGroupReview photos={photos} photoRelationship="same_part_or_area" busy={false} message={null} {...actions} />);
    expect(screen.getByText(/reported by the user, not independently verified/)).toBeInTheDocument();
  });

  it("does not relabel the relationship of an already saved component group", () => {
    render(<PhotoGroupReview photos={photos} photoRelationship="independent" savedForComponent busy={false} message={null} {...callbacks()} />);
    expect(screen.getByRole("combobox", { name: "Photo relationship" })).toHaveValue("independent");
    expect(screen.getByRole("combobox", { name: "Photo relationship" })).toBeDisabled();
  });

  it("shows four labeled source photos and changes only the chosen photo label", async () => {
    const actions = callbacks();
    render(<PhotoGroupReview photos={photos} busy={false} message={null} {...actions} />);
    expect(screen.getByRole("dialog", { name: "Review inspection photos" })).toBeInTheDocument();
    ["Overview", "Close-up", "Label or marking", "Mounting points"].forEach((label, index) => {
      expect(screen.getByRole("img", { name: `Photo ${index + 1}: ${label}` })).toHaveAttribute("src", photos[index].imageBase64);
      expect(screen.getByRole("combobox", { name: `Photo ${index + 1} view` })).toHaveValue(photos[index].label);
    });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Photo 2 view" }), "other");
    expect(actions.onChange).toHaveBeenCalledExactlyOnceWith(photos.map((photo, index) => index === 1 ? { ...photo, label: "other" } : photo));
    expect(photos[1].label).toBe("close_up");
  });

  it("removes only the chosen photo while retaining identities and order", async () => {
    const actions = callbacks();
    render(<PhotoGroupReview photos={photos} busy={false} message={null} {...actions} />);
    await userEvent.click(screen.getByRole("button", { name: "Remove photo 2" }));
    expect(actions.onChange).toHaveBeenCalledExactlyOnceWith([photos[0], photos[2], photos[3]]);
  });

  it("keeps a one-photo draft valid and offers another angle until the four-photo limit", async () => {
    const actions = callbacks();
    const { rerender } = render(<PhotoGroupReview photos={[photos[0]]} busy={false} message={null} {...actions} />);
    expect(screen.getByText(/You can analyze one photo now/)).toBeInTheDocument();
    expect(screen.getByText(/Extra views are optional/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Remove photo/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add another photo" }));
    expect(actions.onAdd).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Analyze 1 photo" }));
    expect(actions.onAnalyze).toHaveBeenCalledTimes(1);
    rerender(<PhotoGroupReview photos={photos} busy={false} message={null} {...actions} />);
    expect(screen.getByRole("button", { name: "Add another photo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Analyze 4 photos" })).toBeEnabled();
  });

  it("makes the chosen main photo first without relabeling or dropping other originals", async () => {
    const actions = callbacks();
    render(<PhotoGroupReview photos={photos} busy={false} message={null} {...actions} />);
    await userEvent.click(screen.getByRole("button", { name: "Use photo 3 as main photo" }));
    expect(actions.onChange).toHaveBeenCalledExactlyOnceWith([photos[2], photos[0], photos[1], photos[3]]);
    expect(actions.onAnalyze).not.toHaveBeenCalled();
    expect(actions.onRelationshipChange).not.toHaveBeenCalled();
  });

  it("keeps the main photo fixed when finishing an already saved link", () => {
    render(<PhotoGroupReview photos={photos} savedActionLabel="Finish dated comparison" busy={false} message={null} {...callbacks()} />);
    expect(screen.queryByRole("button", { name: /as main photo/ })).not.toBeInTheDocument();
  });

  it("separates keeping a draft from explicitly discarding it", async () => {
    const actions = callbacks();
    render(<PhotoGroupReview photos={photos} busy={false} message="Photos saved on this device." {...actions} />);
    expect(screen.getByRole("status")).toHaveTextContent("Photos saved on this device.");
    await userEvent.click(screen.getByRole("button", { name: "Keep draft and close" }));
    expect(actions.onClose).toHaveBeenCalledTimes(1);
    expect(actions.onDiscard).not.toHaveBeenCalled();
    expect(actions.onAnalyze).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    expect(actions.onDiscard).toHaveBeenCalledTimes(1);
  });

  it("blocks all mutating or dismissal controls while saving or analyzing", async () => {
    const actions = callbacks();
    render(<PhotoGroupReview photos={photos.slice(0, 2)} busy message="Saving photos…" {...actions} />);
    screen.getAllByRole("button").forEach((button) => expect(button).toBeDisabled());
    screen.getAllByRole("combobox").forEach((select) => expect(select).toBeDisabled());
    await userEvent.click(screen.getByRole("button", { name: "Discard draft" }));
    await userEvent.click(screen.getByRole("button", { name: "Analyze 2 photos" }));
    expect(actions.onDiscard).not.toHaveBeenCalled();
    expect(actions.onAnalyze).not.toHaveBeenCalled();
    expect(actions.onChange).not.toHaveBeenCalled();
  });
  it("shows the earlier reference separately and labels recovery without including it in the new photo count", async () => {
    const actions = callbacks();
    render(<PhotoGroupReview photos={[photos[0]]} busy={false} message={null}
      referenceNode={<p>Earlier original remains a separate reference.</p>} savedActionLabel="Finish dated comparison" {...actions} />);
    expect(screen.getByText("Earlier original remains a separate reference.")).toBeInTheDocument();
    expect(screen.getAllByRole("combobox")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /Analyze/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Finish dated comparison" }));
    expect(actions.onAnalyze).toHaveBeenCalledTimes(1);
  });
});
