/**
 * One-time repair of event records written before the December 2026 ingestion
 * fixes: broken CivicPlus links, duplicate listings, and the school calendar's
 * random-ID events and candidates.
 *
 * Dry run is the default and only reads. Production writes require both
 * --write and --prod. --prod alone previews production.
 *
 * Run it after the fixes deploy. Then re-ingest right away, because the school
 * and Fanwood library events it deletes come back on the next crawl:
 *
 *   npx tsx scripts/cleanup-prod-data.ts --prod
 *   npx tsx scripts/cleanup-prod-data.ts --write --prod
 *   npx tsx scripts/ingest-events.ts --write --prod --group core-town-school
 *   npx tsx scripts/ingest-events.ts --write --prod --group core-libraries
 *   npx tsx scripts/ingest-events.ts --write --prod --source vacnj-tribe
 */
import { serverFirestore } from "../src/lib/server/ingestion/firebase-admin";
import { applyCleanup, loadCleanupPlan } from "../src/lib/server/ingestion/prod-cleanup";

const args = process.argv.slice(2);
const KNOWN_FLAGS = ["--write", "--prod"];

async function main() {
  const unknown = args.filter((argument) => !KNOWN_FLAGS.includes(argument));
  if (unknown.length) throw new Error(`Unknown argument: ${unknown.join(" ")}`);
  const write = args.includes("--write");
  // Never inherit a production target from ambient deployment env.
  const database = args.includes("--prod") ? "westfieldbuzz-prod" : "westfieldbuzz-dev";
  const db = serverFirestore(database);

  const plan = await loadCleanupPlan(db);
  console.log(JSON.stringify({
    mode: write ? "write" : "dry-run",
    database,
    counts: Object.fromEntries(Object.entries(plan).map(([step, items]) => [step, items.length])),
    ...plan,
    staleCandidateIds: plan.staleCandidateIds.slice(0, 5),
  }, null, 2));
  if (!write) return;

  await applyCleanup(db, plan);
  const { urlFixes, duplicates, deletions, rekeys, staleCandidateIds } = await loadCleanupPlan(db);
  const left = [urlFixes, duplicates, deletions, rekeys, staleCandidateIds]
    .reduce((total, items) => total + items.length, 0);
  console.log(left === 0 ? "Done. Nothing left to clean up." : `Finished with ${left} item(s) left. Run it again.`);
  if (left > 0) process.exitCode = 2;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
