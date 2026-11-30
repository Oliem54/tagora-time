import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const EXPECTED_PROJECT = "qcgvzdlfsxybrmloijpt";
const ONLY_FILE = "supabase/migrations/20261129180000_production_access_containment.sql";
const EXCLUDED = [
  "supabase/migrations/20261128143000_horora_user_central_profiles.sql",
  "supabase/migrations/20261129190000_delivery_company_user_central_rls.sql",
];

if (process.env.HORORA_PHASE_A_APPLY_CONFIRM !== EXPECTED_PROJECT) {
  console.error("Refus. Ce script n'applique rien sans HORORA_PHASE_A_APPLY_CONFIRM.");
  process.exit(2);
}
if (process.env.HORORA_PHASE_A_APPLY_I_UNDERSTAND !== "YES") {
  console.error("Refus. Confirmation explicite absente.");
  process.exit(2);
}
if (!process.env.DATABASE_URL) {
  console.error("Refus. DATABASE_URL absent. Aucune base n'est choisie par le depot.");
  process.exit(2);
}

const sql = readFileSync(ONLY_FILE, "utf8");
for (const excluded of EXCLUDED) {
  if (sql.includes(excluded)) {
    console.error("Refus. Le fichier unique reference une migration exclue.");
    process.exit(2);
  }
}

const result = spawnSync("psql", [process.env.DATABASE_URL, "-v", "ON_ERROR_STOP=1", "-f", ONLY_FILE], {
  stdio: "inherit",
});
process.exit(result.status ?? 1);
