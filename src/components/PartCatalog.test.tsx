import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { findPartNumbers, type CatalogResult } from "../services/partCatalog";
import { PartCatalog } from "./PartCatalog";

vi.mock("../services/partCatalog", async (original) => ({
  ...await original<typeof import("../services/partCatalog")>(), findPartNumbers: vi.fn(),
}));

afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

const search = vi.mocked(findPartNumbers);
const part = { source: "maplev-2026-10", company: "Tesla", context: "Model 3", ref: "P-001",
  name: "Front bumper", side: "", number: "1084168-S0-E" } as const;
const result = [{ input: part.number, entries: [part] }];
function typeNumber(value: string) {
  fireEvent.change(screen.getByLabelText("Number on the part"), { target: { value } });
}
function submit() {
  fireEvent.click(screen.getByRole("button", { name: /^(Look up|Compare numbers)/ }));
}

it("keeps inspection input manual, discloses source and never asserts fit", async () => {
  search.mockResolvedValueOnce(result);
  render(<PartCatalog inspectedNumber={part.number} />);
  expect(screen.getByLabelText("Number on the part")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: /Use inspected number/ }));
  expect(search).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Number on the part")).toHaveValue(part.number);
  submit();
  expect(await screen.findByText("Front bumper")).toBeVisible();
  expect(screen.getByText(/doesn.t confirm fit/i)).toBeVisible();
  expect(screen.getByRole("link", { name: /Tesla OE cross-reference by MapleV/ })).toHaveAttribute("href", "https://maplev.ca/oe-lookup/");
  expect(screen.getByRole("link", { name: "CC BY 4.0" })).toBeVisible();
  typeNumber("0000");
  expect(screen.queryByText("Front bumper")).toBeNull();
  submit();
  expect(screen.getByRole("alert")).toHaveTextContent(/complete/i);
  expect(search).toHaveBeenCalledTimes(1);
});

it("compares supplier groups without calling two revisions interchangeable", async () => {
  const second = "1084168-00-D";
  const entries = [part, { ...part, ref: "P-002", name: "Bumper with logo" }];
  search.mockResolvedValueOnce([{ input: part.number, entries },
    { input: second, entries: entries.map((e) => ({ ...e, number: second })) }]);
  render(<PartCatalog />);
  typeNumber(part.number);
  fireEvent.change(screen.getByLabelText(/Compare with/), { target: { value: second } });
  submit();
  expect(await screen.findByText(/MapleV groups both/)).toHaveTextContent(/P-001, P-002.*revision/i);
  expect(screen.getAllByText("Front bumper")).toHaveLength(2);
  expect(search.mock.calls[0][0]).toEqual([part.number, second]);
});

it("credits the filter supplier and flags dimensions that disagree within a single reference number", async () => {
  const filter = { source: "hdasher-2026-12", company: "MAHLE", ref: "DC-2039C",
    name: "Cabin air filter", number: "LAK516", context: "214 × 193 × 28" } as const;
  search.mockResolvedValueOnce([
    { input: filter.number, entries: [filter, { ...filter, ref: "DC-2317C", context: "218 × 191 × 29" }] },
    { input: "87139-0N010", entries: [{ ...filter, company: "OE", number: "87139-0N010" }] },
  ]);
  render(<PartCatalog />);
  fireEvent.click(screen.getByRole("button", { name: "Try a filter comparison" }));
  expect(search.mock.calls[0][0]).toEqual(["LAK516", "87139-0N010"]);
  expect(screen.getByLabelText("Number on the part")).toHaveValue("LAK516");
  expect(await screen.findByText(/HDASHER groups both/)).toHaveTextContent(/DC-2039C/);
  expect(screen.getByText(/different sizes/i)).toBeVisible();
  expect(screen.getByText(/218 × 191 × 29 mm/)).toBeVisible();
  expect(screen.getByRole("link", { name: /HDASHER filter catalog/ })).toHaveAttribute("href", "https://www.dasherfilter.com/lookup/");
  expect(screen.queryByText(/EPA|Example engine/)).toBeNull();
  expect(screen.getByText(/doesn.t confirm fit/i)).toBeVisible();
});

it("distinguishes formatting from a change in the revision and clears both fields", async () => {
  search.mockResolvedValueOnce([...result, { input: "1084168s0e", entries: [part] }]);
  render(<PartCatalog />);
  typeNumber(part.number);
  fireEvent.change(screen.getByLabelText(/Compare with/), { target: { value: "1084168s0e" } });
  submit();
  expect(await screen.findByText(/Same number after/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  expect(screen.queryByText(/Same number after/)).toBeNull();
  expect(screen.getByLabelText("Number on the part")).toHaveValue("");
  expect(screen.getByLabelText(/Compare with/)).toHaveValue("");
});

it("shows competing labels, with an explicit no-match state for an unknown number", async () => {
  search.mockResolvedValueOnce([{ input: part.number, entries: [part, { ...part, ref: "P-009", name: "Other part" }] },
    { input: "99999", entries: [] }]);
  render(<PartCatalog />);
  typeNumber(part.number);
  fireEvent.change(screen.getByLabelText(/Compare with/), { target: { value: "99999" } });
  submit();
  expect(await screen.findByText("Other part")).toBeVisible();
  expect(screen.getByText(/2 references/)).toBeVisible();
  expect(screen.getByText(/No listing/)).toBeVisible();
});

it("ignores late answers after an edit and recovers from timeout", async () => {
  vi.useFakeTimers();
  let resolve!: (r: CatalogResult[]) => void;
  search.mockReturnValueOnce(new Promise((r) => { resolve = r; }))
    .mockReturnValueOnce(new Promise(() => {}))
    .mockResolvedValueOnce(result);
  render(<PartCatalog />);
  typeNumber(part.number);
  submit();
  typeNumber("04627479AB");
  expect(search.mock.calls[0][1].aborted).toBe(true);
  await act(async () => resolve(result));
  expect(screen.queryByText("Front bumper")).toBeNull();
  submit();
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(screen.getByRole("alert")).toHaveTextContent(/try again/i);
  expect(screen.getByLabelText("Number on the part")).toHaveValue("04627479AB");
  typeNumber(part.number);
  await act(async () => submit());
  expect(screen.getByText("Front bumper")).toBeVisible();
});
