import { useEffect, useRef, useState } from "react";
import { catalogKey, findPartNumbers, type CatalogResult } from "../services/partCatalog";
import index from "../../datasets/verified/parts-v1/index.json";

const field = "mt-1 block min-h-12 w-full min-w-0 rounded-xl border border-[var(--ds-border-em)] bg-[var(--ds-bg)] px-3 font-mono text-base font-medium text-white placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan-200";
const note = "text-sm leading-relaxed text-[var(--ds-fg-3)]";
const unavailable = "Couldn’t load the catalog. Check your connection and try again.";

export function PartCatalog({ inspectedNumber }: { inspectedNumber?: string }) {
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [results, setResults] = useState<CatalogResult[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const firstInput = useRef<HTMLInputElement>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  function resetResults() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setError("");
    setResults([]);
  }

  async function search(number: string, comparison: string) {
    if (busy) return;
    resetResults();
    const inputs = [number.trim()];
    if (comparison.trim()) inputs.push(comparison.trim());
    if (inputs.some((value) => !catalogKey(value))) {
      setError("Enter a complete number from each label, including the last letters. Use at least five characters and one digit.");
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    const timer = window.setTimeout(() => {
      if (request.signal.aborted) return;
      request.abort();
      setBusy(false);
      setError(unavailable);
    }, 8000);
    try {
      const response = await findPartNumbers(inputs, request.signal);
      if (!request.signal.aborted) setResults(response);
    } catch {
      if (!request.signal.aborted) setError(unavailable);
    } finally {
      window.clearTimeout(timer);
      if (pending.current === request) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  return <div className="min-w-0 space-y-4 text-sm text-[var(--ds-fg-1)]">
    <p className={note}>Search {index.numbers.toLocaleString("en-US")} numbers for filters, heavy-duty engine parts and Tesla Model 3 and Y parts. Keep leading zeros and revision suffixes.</p>
    {inspectedNumber && catalogKey(inspectedNumber) && <div className="rounded-lg border border-[var(--ds-border)] px-3 py-2">
      <p className={note}>Check the saved inspection number against the label in this photo.</p>
      <button type="button" className="min-h-11 text-left font-semibold text-cyan-100 underline [overflow-wrap:anywhere]"
        onClick={() => { resetResults(); setFirst(inspectedNumber); firstInput.current?.focus(); }}>
        Use inspected number {inspectedNumber}
      </button>
    </div>}
    <form onSubmit={(event) => { event.preventDefault(); void search(first, second); }} className="space-y-3" aria-label="Part number lookup" autoComplete="off">
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,14rem),1fr))]">
        <label className="min-w-0 font-semibold">Number on the part
          <input ref={firstInput} className={field} value={first} autoCapitalize="characters" spellCheck={false}
            onChange={(e) => { resetResults(); setFirst(e.target.value); }} placeholder="04627479AB" />
        </label>
        <label className="min-w-0 font-semibold">Compare with <span className="font-normal text-[var(--ds-fg-3)]">(optional)</span>
          <input className={field} value={second} autoCapitalize="characters" spellCheck={false}
            onChange={(e) => { resetResults(); setSecond(e.target.value); }} placeholder="Second number" />
        </label>
      </div>
      <div className="flex gap-2">
        <button className="min-h-12 flex-1 rounded-xl bg-slate-100 px-3 font-bold text-slate-950 disabled:opacity-60" disabled={busy} type="submit">
          {busy ? "Searching…" : second.trim() ? "Compare numbers" : "Look up number"}
        </button>
        {(first || second) && <button type="button" className="min-h-12 rounded-xl border border-[var(--ds-border-em)] px-4 font-semibold"
          onClick={() => { resetResults(); setFirst(""); setSecond(""); firstInput.current?.focus(); }}>Clear</button>}
      </div>
    </form>
    {error && <p role="alert" className="text-amber-200">{error}</p>}
    {!first && !second && !inspectedNumber && <div className="flex flex-wrap gap-x-5">
      {[
        ["Try a filter comparison", "LAK516", "87139-0N010"],
        ["Try a Tesla bumper comparison", "1084168-S0-E", "1084168-00-D"],
      ].map(([label, left, right]) => <button key={label} type="button"
        className="min-h-11 font-semibold text-cyan-100 underline underline-offset-4"
        onClick={() => { setFirst(left); setSecond(right); void search(left, right); }}>{label}</button>)}
    </div>}
    <div aria-live="polite" aria-busy={busy}>
      {results.length > 0 && <Results results={results} />}
    </div>
  </div>;
}

function compare(a: CatalogResult, b: CatalogResult) {
  if (!a.entries.length || !b.entries.length) return "Both numbers need a listing to compare them.";
  if (catalogKey(a.input) === catalogKey(b.input)) return "Same number after ignoring spaces, hyphens and case.";
  for (const [source, supplier] of [["maplev-2026-10", "MapleV"], ["hdasher-2026-12", "HDASHER"]]) {
    const shared = a.entries.filter((entry) => entry.source === source &&
      b.entries.some((other) => other.source === source && other.ref === entry.ref));
    if (shared.length) return supplier + " groups both numbers under " + shared.map((entry) => entry.ref).join(", ") +
      ". Check the exact part and revision before ordering.";
  }
  return "Different numbers. These listings don’t establish whether the parts are interchangeable.";
}

function Results({ results }: { results: CatalogResult[] }) {
  const rows = results.flatMap((result) => result.entries);
  const hasTesla = rows.some((entry) => entry.source === "maplev-2026-10");
  const hasFilters = rows.some((entry) => entry.source === "hdasher-2026-12");
  const same = results.length === 2 && catalogKey(results[0].input) === catalogKey(results[1].input);
  return <div className="space-y-3">
    {results.length === 2 && <p className="font-semibold text-cyan-100">{compare(results[0], results[1])}</p>}
    {rows.length > 0 && <p className={note}>A number match doesn’t confirm fit. Check the VIN, build options and revision in an authorized catalog.</p>}
    <div className="grid items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,15rem),1fr))]">
      {(same ? results.slice(0, 1) : results).map(({ input, entries }, i) => <section key={i} aria-label={"Listings for " + input}
        className="min-w-0 rounded-xl border border-[var(--ds-border)] bg-[var(--ds-elevated)] px-4 [overflow-wrap:anywhere]">
        <h3 className="py-3 font-mono font-bold text-cyan-100">{input}</h3>
        {entries.length > 1 && <p className="pb-3 text-amber-200">{entries.length} references use this number.{" "}
          {new Set(entries.filter((e) => e.source === "hdasher-2026-12").map((e) => e.context)).size > 1
            ? "HDASHER lists different sizes. Measure the old filter and check the seal."
            : "Check the exact part and label."}</p>}
        {!entries.length && <p className="pb-4">No listing in this catalog. Check the number or take a closer photo of the label.</p>}
        {entries.map((entry) => <div key={entry.source + entry.ref + entry.number} className="space-y-1 border-t border-[var(--ds-border)] py-3">
          <p className="font-bold">{entry.name}</p>
          {entry.source !== "hdasher-2026-12" && entry.number !== input && <p className="font-mono text-[var(--ds-fg-2)]">{entry.number}</p>}
          {entry.source === "hdasher-2026-12"
            ? <p className={note}>{entry.company !== "HDASHER" && <>{entry.company} number · {entry.number}<br /></>}
              HDASHER · {entry.ref}<br />Size · {entry.context} mm</p>
            : entry.source !== "maplev-2026-10"
            ? <p className={note}>Engine manufacturer · {entry.company}<br />Example engine · {entry.context}
              {entry.models > 1 && " (one of " + entry.models + " listed models)"}<br />
              {entry.source === "epa-hd-2018-11" ? "EPA archive · " : "EPA · Parts Info row "}{entry.ref}</p>
            : <p className={note}>{entry.context}<br />MapleV · {entry.ref}{entry.side && " · " + entry.side}</p>}
        </div>)}
      </section>)}
    </div>
    {rows.some((entry) => entry.source.startsWith("epa-")) && <p className={note}>
      <a className="inline-block min-h-11 content-center underline" href="https://www.epa.gov/compliance-and-fuel-economy-data/annual-certification-data-vehicles-engines-and-equipment" target="_blank" rel="noreferrer">U.S. EPA heavy-duty engine data</a>
      {rows.some((entry) => entry.source === "epa-hd-2026-10") && " · October 2026"}
      {rows.some((entry) => entry.source === "epa-hd-2018-11") && " · November 2018 archive"}
    </p>}
    {hasTesla && <p className={note}>
      <a className="block min-h-11 content-center underline" href="https://maplev.ca/oe-lookup/" target="_blank" rel="noreferrer">Tesla OE cross-reference by MapleV (maplev.ca)</a>
      Adapted October 2026 data · <a className="inline-block min-h-11 content-center underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>
    </p>}
    {hasFilters && <p className={note}>
      <a className="block min-h-11 content-center underline" href="https://www.dasherfilter.com/lookup/" target="_blank" rel="noreferrer">HDASHER filter catalog</a>
      Selected references with spacing normalized · <a className="inline-block min-h-11 content-center underline" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a><br />
      Sizes refer to HDASHER filters. Verify the size, seal and fit for your vehicle.
    </p>}
  </div>;
}
