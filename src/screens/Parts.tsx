import { Link } from "react-router-dom";
import { BrandLockup } from "../components/BrandLockup";
import { PartCatalog } from "../components/PartCatalog";

export default function Parts() {
  return <main className="ds-history-page min-h-dvh px-4 pb-12 pt-[max(16px,env(safe-area-inset-top))] text-[var(--ds-fg-1)]">
    <div className="mx-auto max-w-2xl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <BrandLockup size="sm" />
        <nav aria-label="Parts navigation" className="flex gap-3 text-sm font-semibold">
          <Link className="min-h-11 content-center" to="/history">Saved scans</Link>
          <Link className="min-h-11 content-center rounded-xl border border-[var(--ds-border-em)] px-3" to="/scan">Scan</Link>
        </nav>
      </header>
      <h1 className="mt-8 text-3xl font-bold tracking-tight">Part numbers</h1>
      <div className="mt-5 rounded-2xl border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4 sm:p-6">
        <PartCatalog />
      </div>
      <p className="mt-4 text-sm leading-relaxed text-[var(--ds-fg-3)]">Numbers are compared on your device. This lookup uses no scan credits and leaves saved scans unchanged.</p>
    </div>
  </main>;
}
