#!/usr/bin/env node
/**
 * FintekPro Schema Migration Parity Check (Rule 5)
 *
 * Ensures every newly added `pgTable("table_name", ...)` in staged schema files
 * (`shared/schema.ts` or `shared/schema/*.ts`) has corresponding DDL in either
 * `server/startup/schema-repairs.ts` or a versioned SQL file in `migrations/`.
 *
 * Prevents silent production DB write-back failures caused by Drizzle schema drift.
 */

import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, "..");

function collectKnownDdlTables() {
	const tables = new Set();
	const ddlSources = [];

	const repairsPath = path.join(PROJECT_ROOT, "server/startup/schema-repairs.ts");
	if (fs.existsSync(repairsPath)) {
		ddlSources.push(fs.readFileSync(repairsPath, "utf-8"));
	}

	const migrationsDir = path.join(PROJECT_ROOT, "migrations");
	if (fs.existsSync(migrationsDir)) {
		for (const file of fs.readdirSync(migrationsDir)) {
			if (file.endsWith(".sql")) {
				ddlSources.push(fs.readFileSync(path.join(migrationsDir, file), "utf-8"));
			}
		}
	}

	const createRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:"?public"?\.)?"?([a-zA-Z0-9_]+)"?/gi;
	for (const src of ddlSources) {
		let m;
		while ((m = createRe.exec(src)) !== null) {
			tables.add(m[1].toLowerCase());
		}
	}
	return tables;
}

export function checkStagedSchemaParity() {
	let stagedDiff = "";
	try {
		stagedDiff = execSync("git diff --cached -- unified=0 -- shared/schema.ts shared/schema/", {
			cwd: PROJECT_ROOT,
			encoding: "utf-8",
			stdio: ["ignore", "pipe", "ignore"],
		});
	} catch {
		return [];
	}

	if (!stagedDiff.trim()) return [];

	const knownDdl = collectKnownDdlTables();
	const missing = [];
	const addedTableRe = /^\+.*pgTable\(\s*["'`]([a-zA-Z0-9_]+)["'`]/gm;
	let m;
	while ((m = addedTableRe.exec(stagedDiff)) !== null) {
		const tableName = m[1].toLowerCase();
		if (!knownDdl.has(tableName)) {
			missing.push(tableName);
		}
	}
	return Array.from(new Set(missing));
}

if (process.argv[1] === __filename) {
	const missing = checkStagedSchemaParity();
	if (missing.length > 0) {
		console.error("❌ [SCHEMA PARITY] Newly staged Drizzle tables missing SQL DDL in migrations/ or schema-repairs.ts:");
		for (const t of missing) console.error(`   • ${t}`);
		process.exit(1);
	}
	console.log("✅ Schema migration parity check passed.");
}
