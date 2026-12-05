import fs from "fs";
import path from "path";

const ROOT = "/Users/sangrammohanty/Documents/GitHub/FintekPro";
const VD_IDS_PATH = path.join(ROOT, "server/services/nism-vd-chapter-youtube-ids.json");
const ALL_IDS_PATH = path.join(ROOT, "server/services/nism-all-youtube-ids.json");
const OUT_LINKS_PATH = path.join(ROOT, "server/services/nism-all-youtube-links.json");

const vdIds = JSON.parse(fs.readFileSync(VD_IDS_PATH, "utf8"));
const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));

/**
 * Recursively resolves "reuse:<courseId>:<chapter>" pointers across V-D and all NISM courses.
 */
function resolveVideoId(rawVal, depth = 0) {
  if (depth > 4) return { ytId: "", reusedFrom: null };
  const val = String(rawVal || "").trim();
  if (!val) return { ytId: "", reusedFrom: null };
  if (val.startsWith("reuse:")) {
    const [, srcCourse, srcCh] = val.split(":");
    if (srcCourse === "nism-vd") {
      return { ytId: String(vdIds[srcCh] || "").trim(), reusedFrom: `nism-vd:${srcCh}` };
    }
    const nested = allIds[srcCourse]?.[srcCh];
    const resolved = resolveVideoId(nested, depth + 1);
    return { ytId: resolved.ytId, reusedFrom: `${srcCourse}:${srcCh}` };
  }
  return { ytId: val, reusedFrom: null };
}

const out = {};
let mapped = 0;

for (const [courseId, entries] of Object.entries(allIds)) {
  const courseMap = {};
  for (const [chKey, rawVal] of Object.entries(entries)) {
    if (chKey.startsWith("_")) continue;
    const { ytId, reusedFrom } = resolveVideoId(rawVal);
    if (ytId) {
      courseMap[chKey] = {
        youtubeVideoId: ytId,
        youtubeUrl: `https://www.youtube.com/watch?v=${ytId}`,
        reusedFrom,
      };
      mapped++;
    }
  }
  out[courseId] = courseMap;
}

fs.writeFileSync(OUT_LINKS_PATH, JSON.stringify(out, null, 2));
console.log(`Synced ${mapped} chapter YouTube links across ${Object.keys(out).length} courses -> ${OUT_LINKS_PATH}`);
