import { Link } from "react-router-dom";
import { BrandLockup } from "../components/BrandLockup";
import { PartCatalog } from "../components/PartCatalog";
import { PartMeasure } from "../components/PartMeasure";

export default function Parts({ measure = false }: { measure?: boolean }) {
  return <main className="ds-history-page min-h-dvh px-4 pb-12 pt-[max(16px,env(safe-area-inset-top))] text-[var(--ds-fg-1)]">
    <div className="mx-auto max-w-2xl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <BrandLockup size="sm" />
        <nav aria-label="Parts navigation" className="flex gap-3 text-sm font-semibold">
          <Link className="min-h-11 content-center" to="/history">Saved scans</Link>
          <Link className="min-h-11 content-center rounded-xl border border-[var(--ds-border-em)] px-3" to="/scan">Scan</Link>
        </nav>
      </header>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-bold tracking-tight">{measure ? "Measure a part" : "Part numbers"}</h1>
        <Link className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--ds-border-em)] px-3 text-sm font-semibold text-cyan-100" to={measure ? "/parts" : "/measure"}>
          {measure ? "Part numbers" : "Measure a part"}
        </Link>
      </div>
      <div className="mt-5 rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 sm:p-6">
        {measure ? <PartMeasure /> : <PartCatalog />}
      </div>
      <p className="mt-4 text-sm leading-relaxed text-[var(--ds-fg-3)]">{measure
        ? "This tool keeps the photo on your device and uses no scan credits. To keep a reading with a scan, open Measure this part in Saved scans."
        : "Numbers are compared on your device. This lookup uses no scan credits and leaves saved scans unchanged."}</p>
    </div>
  </main>;
}
