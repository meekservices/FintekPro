#!/usr/bin/env node
/**
 * Syncs Clara-CBO's active applied Green-Zone SOP parameters from PostgreSQL
 * `academy_sop_amendments` into `scripts/active-green-zone-sop.json` so local
 * TTS and Swift Broadcast Studio renderers consume evolved parameters automatically.
 *
 * Usage:
 *   node scripts/sync-active-sop-params.mjs [--dry-run]
 */

import fs from "node:fs";
import path from "node:path";
import pg from "pg";

const { Pool } = pg;
const ROOT = path.resolve(import.meta.dirname, "..");
const SOP_FILE = path.join(ROOT, "scripts", "active-green-zone-sop.json");
const DRY_RUN = process.argv.includes("--dry-run");

const DEFAULTS = {
  sop_version: "YT-SOP v3.6.0",
  shorts_per_day: 2,
  practice_with_me_mix_pct: 40,
  thumbnail_max_words: 5,
  beat_duration_sec: 9,
  hook_max_sec: 12,
  tts_speaking_rate: 1.0,
  peak_short_slots_ist: ["08:00", "13:15"],
  peak_main_slot_ist: "19:30",
  priority_exam_tracks: ["nism", "irdai", "cfp", "frm", "cfa"],
};

async function main() {
  const t0 = Date.now();
  const merged = {
    ...DEFAULTS,
    ...(fs.existsSync(SOP_FILE) ? JSON.parse(fs.readFileSync(SOP_FILE, "utf8")) : {}),
  };

  const dbUrl = process.env.PRODUCTION_DATABASE_URL || process.env.DATABASE_URL;
  let amendmentsApplied = 0;

  if (dbUrl) {
    const pool = new Pool({ connectionString: dbUrl, max: 2, connectionTimeoutMillis: 5000 });
    try {
      const res = await pool.query(
        `SELECT parameter_key, proposed_value, sop_version
           FROM academy_sop_amendments
          WHERE status IN ('auto_applied', 'approved')
          ORDER BY applied_at ASC NULLS LAST, id ASC`,
      );
      for (const row of res.rows) {
        if (row.parameter_key in merged) {
          merged[row.parameter_key] = row.proposed_value;
          amendmentsApplied++;
        }
        if (row.sop_version) merged.sop_version = row.sop_version;
      }
    } finally {
      await pool.end().catch(() => {});
    }
  }

  merged.synced_at = new Date().toISOString();
  if (!DRY_RUN) {
    fs.writeFileSync(SOP_FILE, JSON.stringify(merged, null, 2) + "\n");
  }

  console.log(
    JSON.stringify({
      event: "SYNC_ACTIVE_SOP_COMPLETE",
      dryRun: DRY_RUN,
      dbConnected: Boolean(dbUrl),
      amendmentsApplied,
      active: merged,
      latency_ms: Date.now() - t0,
      status: "ok",
    }),
  );
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "SYNC_ACTIVE_SOP_ERROR", message: err.message || String(err) }));
  process.exit(1);
});
