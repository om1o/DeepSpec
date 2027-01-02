// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { catalogKey, catalogPage, findPartNumbers } from "./partCatalog";
import index from "../../datasets/verified/parts-v1/index.json";

const base = "datasets/verified/parts-v1/pages";
const pageText = (page: number) => readFileSync(base + "/" + page + ".json", "utf8");
const readPage = async (url: string) => {
  const page = /\/pages\/(\d+)\.json/.exec(url);
  if (!page) throw new Error("Unexpected asset " + url);
  return new Response(pageText(Number(page[1])));
};

describe("public parts index", () => {
  it("keeps zeros, periods and revisions and rejects broad or invalid queries", () => {
    expect(catalogKey(" 00123-ab ")).toBe("00123AB");
    expect(catalogKey("124.0002.08")).toBe("124.0002.08");
    expect(catalogKey("1084168 s0 e")).toBe("1084168S0E");
    expect(catalogKey("HU 8007/1 z")).toBe("HU8007/1Z");
    expect(catalogKey("C 29 035/1-2")).toBeNull();
    expect(catalogKey("LAK516/12345")).toBeNull();
    for (const bad of ["", "0", "0000000", "000.000", "A12", "ABCDX", "AB12XX", "12345*", "1".repeat(33),
      "12/234", "45678-", "46464.", ".12345", "５４３２１", "A%20B2", "A\nBCDE5"]) expect(catalogKey(bad)).toBeNull();
  });

  it("reaches every unique number and source row, including page boundaries", () => {
    const numbers = new Set(), rows = new Set();
    expect(readdirSync(base).length).toBe(index.upperBounds.length);
    for (const [page, upper] of index.upperBounds.entries()) {
      const raw = pageText(page);
      expect(raw).not.toMatch(/partslink|https?:|scan_id|photo_id|user_id/i);
      const data = JSON.parse(raw);
      const keys = Object.keys(data).sort();
      expect(keys.at(-1)).toBe(upper);
      expect(keys.length).toBeLessThanOrEqual(512);
      for (const key of keys) {
        if (catalogPage(key) !== page) throw new Error("Wrong page " + key);
        numbers.add(key);
        for (const row of data[key]) {
          if (catalogKey(row.number) !== key) throw new Error("Misfiled " + row.number);
          rows.add([row.source, row.ref, row.number].join("/"));
        }
      }
    }
    expect(numbers.size).toBe(index.numbers);
    expect(rows.size).toBe(index.references);
    expect(numbers.size).toBeGreaterThan(13000);
    expect(catalogPage("ZZZZZZZZZ")).toBe(-1);
  });

  it("only fetches the required page once and retains the two original revisions", async () => {
    const get = vi.fn(readPage);
    const found = await findPartNumbers(["1084168-S0-E", "1084168-00-D"], new AbortController().signal, get);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).not.toMatch(/1084168|partNumber/);
    expect(found.map((r) => r.entries[0].number)).toEqual(["1084168-S0-E", "1084168-00-D"]);
    expect(found.map((r) => r.entries[0].ref)).toEqual(["P-001", "P-001"]);
  });

  it("returns the full reference list for both sides of each comparison", async () => {
    // Reuse parsed pages to measure the actual lookup logic without simulating network latency.
    const pages = index.upperBounds.map((_, page) => JSON.parse(pageText(page)));
    const responses = pages.map((data) => Object.assign(new Response(), { json: async () => data }));
    const get = async (url: string) => responses[Number(/\/pages\/(\d+)\.json/.exec(url)?.[1])];
    const expected = Object.assign({}, ...pages);
    const keys = Object.keys(expected).sort();
    const signal = new AbortController().signal;
    const pairs = process.env.DEEPSPEC_CATALOG_SCALE === "1" ? 1_000_000 : keys.length;
    expect(pairs).toBeLessThanOrEqual(keys.length * (keys.length - 1));
    for (let i = 0; i < pairs; i++) {
      const left = keys[i % keys.length];
      const right = keys[(i + 1 + Math.floor(i / keys.length)) % keys.length];
      const [a, b] = await findPartNumbers([left.toLowerCase(), right], signal, get);
      if (JSON.stringify(a.entries) !== JSON.stringify(expected[left])
        || JSON.stringify(b.entries) !== JSON.stringify(expected[right])) {
        throw new Error("Incorrect comparison for " + left + " and " + right);
      }
    }
  }, process.env.DEEPSPEC_CATALOG_SCALE === "1" ? 3_600_000 : 120_000);

  it("returns competing records and exact misses without guessing", async () => {
    const [a, b] = await findPartNumbers(["A0041534228", "1084168-S0-Z"], new AbortController().signal, readPage);
    expect(a.entries.filter((entry) => entry.source === "epa-hd-2026-10")).toHaveLength(8);
    expect(a.entries.filter((entry) => entry.source === "epa-hd-2018-11").map((entry) => entry.ref)).toEqual(["1996-2011 L1996"]);
    expect(a.entries.every((e) => e.company === "Detroit Diesel Corporation")).toBe(true);
    expect(b.entries).toEqual([]);
    const [injector] = await findPartNumbers(["04627479ab"], new AbortController().signal, readPage);
    expect(injector.entries[0]).toMatchObject({ number: "04627479AB", name: "Fuel Injector", company: "FCA US LLC", context: "6.4L BGE" });
    const archive = await findPartNumbers(["180-370010", "FR-15-66LM-ASSY"], new AbortController().signal, readPage);
    expect(archive[0].entries).toContainEqual(expect.objectContaining({
      source: "epa-hd-2018-11", name: "Fuel injector", company: "American Alternative Fuel",
    }));
    expect(archive[1].entries).toContainEqual(expect.objectContaining({
      source: "epa-hd-2018-11", ref: "2012-2016 F5", company: "Auto Gas America", context: "L96",
    }));
    for (const absent of [["40-DL001", "40-DL201"], ["00000000AA", "1234567"], ["9999999", "99999999"]]) {
      const results = await findPartNumbers(absent, new AbortController().signal, readPage);
      expect(results.flatMap((match) => match.entries)).toEqual([]);
    }
  });

  it("keeps a filter suffix and shows the supplier dimensions for each competing reference", async () => {
    const signal = new AbortController().signal;
    const [baseFilter, revision] = await findPartNumbers(["LAK 516", "LAK516/1"], signal, readPage);
    expect(baseFilter.entries.map((entry) => entry.ref)).toEqual(["DC-2039C", "DC-2039N", "DC-2317C"]);
    expect(revision.entries.map((entry) => entry.ref)).toEqual(["DC-2039C", "DC-2039N"]);
    expect(baseFilter.entries[2]).toMatchObject({ company: "MAHLE", context: "218 × 191 × 29" });
    const [oil] = await findPartNumbers(["HU 8007/1 z"], signal, readPage);
    expect(oil.entries).toEqual([{ number: "HU8007/1z", source: "hdasher-2026-12", ref: "DO-3530",
      company: "MANN-FILTER", name: "Oil filter", context: "OD 76.5 × ID 29 × H 110.5" }]);
  });

  it("keeps outages, malformed data and invalid input separate from empty results", async () => {
    const signal = new AbortController().signal;
    const incomplete = JSON.parse(pageText(catalogPage("04627479AB")));
    const missing = structuredClone(incomplete);
    incomplete["04627479AB"] = [];
    delete missing["04627479AB"];
    for (const response of [new Response("", { status: 503 }), new Response("<html>"), Response.json({}),
      Response.json(incomplete), Response.json(missing),
      Response.json({ "04627479AB": [{ number: "12345" }] })]) {
      await expect(findPartNumbers(["04627479AB"], signal, async () => response)).rejects.toThrow();
    }
    const get = vi.fn(readPage);
    for (const invalid of [[], ["A2"], ["04627479AB", "**"], ["11111", "22222", "33333"]]) {
      await expect(findPartNumbers(invalid, signal, get)).rejects.toThrow();
    }
    expect(get).not.toHaveBeenCalled();
  });
});
