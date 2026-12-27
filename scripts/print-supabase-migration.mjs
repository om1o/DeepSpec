import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const migrationsDir = join(process.cwd(), "supabase", "migrations");
const migrationFiles = readdirSync(migrationsDir)
  .filter((name) => name.endsWith(".sql"))
  .sort();
const sql = migrationFiles
  .map((name) => [
    `-- ${name}`,
    readFileSync(join(migrationsDir, name), "utf8").trim(),
  ].join("\n"))
  .join("\n\n");

console.log("DeepSpec Supabase migration SQL");
console.log("================================");
console.log("");
console.log("This is the full migration history for a fresh project. Printing it changes nothing.");
console.log("For an existing project, check supabase/diagnostics/backend_inventory.sql and reconcile migration history first.");
console.log("Do not replay the full history on an initialized database.");
console.log("For a two-account sync check that writes QA fixtures, see docs/BACKEND_AND_TOOLS.md before running:");
console.log("");
console.log("  npm run verify:supabase");
console.log("");
console.log("Do not paste this into a browser console. Run it only in the Supabase SQL Editor for the DeepSpec project.");
console.log("");
console.log(sql);
