import index from "../../datasets/verified/parts-v1/index.json";

// Vite emits content-hashed URLs. Nothing from a scan or a typed number goes in the request.
const pages = import.meta.glob<string>("../../datasets/verified/parts-v1/pages/*.json", {
  eager: true, import: "default", query: "?url&no-inline",
});

export type CatalogEntry = {
  number: string;
  ref: string;
  name: string;
  company: string;
  context: string;
} & (
  | { source: "epa-hd-2026-10" | "epa-hd-2018-11"; models: number }
  | { source: "maplev-2026-10"; side: "" | "Left" | "Right" }
  | { source: "hdasher-2026-12" }
);

export type CatalogResult = { input: string; entries: CatalogEntry[] };

export function catalogKey(input: string) {
  const text = input.trim();
  if (!/^[a-zA-Z0-9]+(?:[ .-][a-zA-Z0-9]+)*$/.test(text)
    && !/^[a-zA-Z][a-zA-Z0-9]*(?:[ -][a-zA-Z0-9]+)*(?:\/[a-zA-Z0-9](?: ?[a-zA-Z0-9]){0,2})+$/.test(text)) return null;
  const key = text.replace(/[ -]/g, "").toUpperCase();
  return key.length >= 5 && key.length <= 32 && /\d/.test(key) && !/^[0.]+$|XX/.test(key) ? key : null;
}

export function catalogPage(key: string, bounds = index.upperBounds) {
  let lo = 0, hi = bounds.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (bounds[mid] < key) lo = mid + 1;
    else hi = mid;
  }
  return lo === bounds.length ? -1 : lo;
}

function matches(entry: CatalogEntry, key: string) {
  return entry && typeof entry.number === "string" && catalogKey(entry.number) === key
    && [entry.ref, entry.name, entry.company, entry.context].every((v) => typeof v === "string" && v.trim())
    && (((entry.source === "epa-hd-2026-10" || entry.source === "epa-hd-2018-11") && Number.isInteger(entry.models) && entry.models > 0)
      || (entry.source === "maplev-2026-10" && ["", "Left", "Right"].includes(entry.side))
      || (entry.source === "hdasher-2026-12" && /^D[ACO]-\d{4}(\/[24])?[A-Z]?$/.test(entry.ref)));
}

async function loadPage(page: number, signal: AbortSignal, get: typeof fetch) {
  const url = pages["../../datasets/verified/parts-v1/pages/" + page + ".json"];
  if (!url) throw new Error("Missing catalog page");
  const response = await get(url, { signal, credentials: "omit", redirect: "error" });
  if (!response.ok) throw new Error("Catalog unavailable");
  const data = await response.json();
  const expected = Math.min(512, index.numbers - 512 * page);
  if (!data || !Object.hasOwn(data, index.upperBounds[page]) || Object.keys(data).length !== expected) {
    throw new Error("Wrong or incomplete catalog page");
  }
  return data as Record<string, CatalogEntry[]>;
}

export async function findPartNumbers(inputs: string[], signal: AbortSignal, get = fetch): Promise<CatalogResult[]> {
  if (!inputs.length || inputs.length > 2) throw new Error("Enter one or two part numbers");
  const queries = inputs.map((input) => {
    const key = catalogKey(input);
    if (!key) throw new Error("Invalid part number");
    return { input, key, page: catalogPage(key) };
  });
  const requests = new Map<number, ReturnType<typeof loadPage>>();
  return Promise.all(queries.map(async ({ input, key, page }) => {
    if (page === -1) return { input, entries: [] };
    const request = requests.get(page) ?? loadPage(page, signal, get);
    requests.set(page, request);
    const data = await request;
    if (!Object.hasOwn(data, key)) return { input, entries: [] };
    const entries = data[key];
    if (!Array.isArray(entries) || !entries.length || !entries.every((entry) => matches(entry, key))) {
      throw new Error("Invalid catalog result");
    }
    return { input, entries };
  }));
}
