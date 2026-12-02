import fs from "fs";
import path from "path";

const ROOT = "/Users/sangrammohanty/Documents/GitHub/FintekPro";
const VD_IDS_PATH = path.join(ROOT, "server/services/nism-vd-chapter-youtube-ids.json");
const ALL_IDS_PATH = path.join(ROOT, "server/services/nism-all-youtube-ids.json");
const OUT_LINKS_PATH = path.join(ROOT, "server/services/nism-all-youtube-links.json");

const vdIds = JSON.parse(fs.readFileSync(VD_IDS_PATH, "utf8"));
const allIds = JSON.parse(fs.readFileSync(ALL_IDS_PATH, "utf8"));

const out = {};
let mapped = 0;

for (const [courseId, entries] of Object.entries(allIds)) {
  const courseMap = {};
  for (const [chKey, rawVal] of Object.entries(entries)) {
    if (chKey.startsWith("_")) continue;
    let ytId = String(rawVal || "").trim();
    let reusedFrom = null;
    if (ytId.startsWith("reuse:nism-vd:")) {
      const vdCh = ytId.slice("reuse:nism-vd:".length);
      ytId = String(vdIds[vdCh] || "").trim();
      reusedFrom = `nism-vd:${vdCh}`;
    }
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
