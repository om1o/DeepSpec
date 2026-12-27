import { readdirSync, readFileSync } from "node:fs";

// The linked guide is the catalog. Listing a tool must never load its implementation.
const guide = readFileSync(new URL("../docs/BACKEND_AND_TOOLS.md", import.meta.url), "utf8");
const terms = process.argv.slice(2).join(" ").toLowerCase().split(/\s+/).filter(Boolean);
const matches = [];

function include(section, row) {
  const text = `${section} ${row}`.toLowerCase();
  if (terms.every((term) => text.includes(term))) matches.push({ section, row });
}

let heading = "Start here";
for (const line of guide.split(/\r?\n/)) {
  if (line.startsWith("## ")) heading = line.slice(3);
  // Table headers are plain text. Each indexed row starts with a code-formatted name.
  if (line.startsWith("| `")) {
    const sources = [];
    const row = line.slice(2, -2).replace(/\[([^\]]+)\]\(\.\.\/([^)]+)\)/g, (_, label, path) => {
      sources.push(path);
      return label;
    }).replaceAll("`", "");
    include(heading, sources.length ? `${row}  [${sources.join(", ")}]` : row);
  }
}

if (terms.length) {
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of readdirSync(migrations).sort()) {
    if (file.endsWith(".sql")) include("Supabase migrations", `supabase/migrations/${file}`);
  }
}

if (!matches.length) {
  console.error("No matches. Run npm run tools for the full directory.");
  process.exitCode = 1;
} else {
  console.log("DeepSpec · docs/BACKEND_AND_TOOLS.md · search with npm run tools -- <words>");
  let previous;
  for (const { section, row } of matches) {
    if (section !== previous) console.log(`\n${section}`);
    console.log(row);
    previous = section;
  }
}
