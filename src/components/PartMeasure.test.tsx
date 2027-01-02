import { fireEvent, render, screen } from "@testing-library/react";
import { PartMeasure } from "./PartMeasure";

const source = "data:image/png;base64,example";

function loadPhoto(width = 1200, height = 600) {
  const image = screen.getByAltText("Original photo for measuring");
  Object.defineProperties(image, { naturalWidth: { value: width }, naturalHeight: { value: height } });
  Object.defineProperty(image, "getBoundingClientRect", { value: () => ({ left: 5, top: 20, width: 240, height: 120 }) });
  fireEvent.load(image);
  return (x: number, y: number) => fireEvent.click(image, { clientX: 5 + x, clientY: 20 + y, detail: 1 });
}

it("places four points, rejects tiny spans and updates length using the same photo", () => {
  const use = vi.fn();
  const view = render(<PartMeasure src={source} onUse={use} />);
  const tap = loadPhoto();
  const scale = screen.getByLabelText("Reference length");
  fireEvent.change(scale, { target: { value: "100" } });
  tap(10, 20); tap(11, 20);
  expect(screen.getByRole("alert")).toHaveTextContent(/farther apart/i);
  tap(210, 20); tap(10, 80); tap(110, 80);
  expect(screen.getByLabelText("Estimated length")).toHaveTextContent("50 mm");
  expect(screen.getByText("5 cm · 1.97 in")).toBeInTheDocument();
  fireEvent.change(scale, { target: { value: "50" } });
  expect(screen.getByLabelText("Estimated length")).toHaveTextContent("25 mm");
  expect(use).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Use in service record" }));
  expect(use).toHaveBeenCalledWith(expect.objectContaining({ reading: "25", unit: "mm", instrument: "DeepSpec photo ruler" }));
  fireEvent.click(screen.getByRole("button", { name: "Undo point" }));
  expect(screen.queryByLabelText("Estimated length")).toBeNull();
  tap(210, 80);
  expect(screen.getByLabelText("Estimated length")).toHaveTextContent("50 mm");
  view.rerender(<PartMeasure src="data:image/png;base64,other" onUse={use} />);
  expect(screen.queryByLabelText("Estimated length")).toBeNull();
  expect(screen.getByLabelText("Reference length")).toHaveValue("");
  fireEvent.error(screen.getByAltText("Original photo for measuring"));
  expect(screen.getByRole("alert")).toHaveTextContent(/couldn.t open/i);
  expect(screen.queryByText("Use in service record")).toBeNull();
});

it("keeps typed iPhone readings separate from the scale and never claims an automatic import", () => {
  const use = vi.fn();
  render(<PartMeasure src={source} onUse={use} />);
  fireEvent.change(screen.getByLabelText("Reference length"), { target: { value: "100" } });
  fireEvent.click(screen.getByRole("button", { name: "iPhone Measure" }));
  const input = screen.getByLabelText("iPhone reading");
  expect(input).toHaveValue("");
  fireEvent.change(input, { target: { value: "2,50" } });
  fireEvent.change(screen.getByLabelText("Length unit"), { target: { value: "in" } });
  expect(screen.getByText("63.5 mm · 6.35 cm")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Use in service record" }));
  expect(use).toHaveBeenCalledWith(expect.objectContaining({ reading: "2.50", unit: "in", instrument: "iPhone Measure" }));
  fireEvent.change(input, { target: { value: "-2" } });
  expect(screen.queryByLabelText("Estimated length")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Photo ruler" }));
  expect(screen.queryByLabelText("Estimated length")).toBeNull();
});

it("rejects unsafe selections and releases the device photo when replaced or closed", () => {
  const createObjectURL = vi.fn().mockReturnValueOnce("blob:one").mockReturnValueOnce("blob:two");
  const revokeObjectURL = vi.fn();
  vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
  try {
    const view = render(<PartMeasure />);
    const pick = (type: string) => fireEvent.change(screen.getByLabelText("Choose photo"), { target: { files: [new File(["photo"], "test", { type })] } });
    expect(screen.getByLabelText("Take photo")).toHaveAttribute("capture", "environment");
    pick("image/svg+xml");
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/photo/i);
    pick("image/jpeg");
    expect(screen.getByAltText("Original photo for measuring")).toHaveAttribute("src", "blob:one");
    pick("image/png");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:one");
    view.unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:two");
  } finally { vi.unstubAllGlobals(); }
});

it("keeps the calibration while enlarging a portrait photo", () => {
  render(<PartMeasure src={source} />);
  const tap = loadPhoto(600, 1200);
  fireEvent.change(screen.getByLabelText("Reference length"), { target: { value: "100" } });
  tap(10, 20); tap(210, 20);
  fireEvent.click(screen.getByRole("button", { name: "Enlarge photo" }));
  expect(screen.getByText("2/4")).toBeInTheDocument();
  tap(10, 80); tap(110, 80);
  fireEvent.click(screen.getByRole("button", { name: "Fit photo" }));
  expect(screen.getByLabelText("Estimated length")).toHaveTextContent("50 mm");
});

it("supports placing marks with the keyboard and clearing the scale", () => {
  render(<PartMeasure src={source} />);
  loadPhoto();
  const button = screen.getByRole("button", { name: "Mark endpoints on the photo" });
  fireEvent.change(screen.getByLabelText("Reference length"), { target: { value: "10" } });
  for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
    fireEvent.keyDown(button, { key, shiftKey: true });
    fireEvent.click(button, { detail: 0 });
  }
  expect(screen.getByLabelText("Estimated length")).toHaveTextContent("5 mm");
  fireEvent.click(screen.getByRole("button", { name: "New length" }));
  expect(screen.getByText("2/4")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Start over" }));
  expect(screen.getByText("0/4")).toBeInTheDocument();
  expect(screen.queryByLabelText("Estimated length")).toBeNull();
});
