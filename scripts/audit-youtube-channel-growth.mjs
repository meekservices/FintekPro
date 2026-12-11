#!/usr/bin/env node
/**
 * FintekPro Autonomous YouTube Growth & Channel Telemetry Auditor (Read-Only)
 * Inspects channel stats, playlists, top/bottom performing videos, Shorts ratio,
 * comment engagement, CTA coverage, and monetization funnel leakage (~15 quota units).
 *
 * Compliant with YT-SOP v2.2.0 & GCR v1.0 (zero secrets printed, structured JSON output).
 */

import fs from "fs";
import path from "path";

const ROOT = path.resolve(import.meta.dirname, "..");

/**
 * Loads env key-value pairs without exposing secrets.
 * @param {string} p
 * @returns {Record<string, string>}
 */
function loadEnvFile(p) {
  if (!fs.existsSync(p)) return {};
  const map = {};
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = t.indexOf("=");
    map[t.slice(0, i).trim()] = t.slice(i + 1).trim().replace(/^['"]|['"]$/g, "");
  }
  return map;
}

/**
 * Refreshes YouTube OAuth2 access token.
 * @returns {Promise<string>}
 */
async function getAccessToken() {
  const env = { ...loadEnvFile(path.join(ROOT, ".env")), ...loadEnvFile(path.join(ROOT, ".env.youtube")) };
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: env.YOUTUBE_CLIENT_ID || env.GOOGLE_CALENDAR_CLIENT_ID,
      client_secret: env.YOUTUBE_CLIENT_SECRET || env.GOOGLE_CALENDAR_CLIENT_SECRET,
      refresh_token: env.YOUTUBE_REFRESH_TOKEN,
      grant_type: "refresh_token",
    }),
  });
  const tok = await res.json();
  if (!tok.access_token) throw new Error(`OAuth failed: ${tok.error || "unknown"}`);
  return tok.access_token;
}

/**
 * Parses ISO-8601 duration (PT1M52S) into seconds.
 * @param {string} iso
 * @returns {number}
 */
function parseDurationSec(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(iso || "");
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

async function main() {
  const token = await getAccessToken();
  const headers = { Authorization: `Bearer ${token}` };

  // 1. Channel overview + uploads playlist
  const chRes = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics,contentDetails,brandingSettings&mine=true",
    { headers }
  );
  const chJson = await chRes.json();
  if (!chRes.ok || !chJson.items?.length) throw new Error(`Channel lookup failed: ${JSON.stringify(chJson)}`);
  const ch = chJson.items[0];
  const uploadsPl = ch.contentDetails.relatedPlaylists.uploads;

  // 2. Fetch up to 350 uploaded video IDs from uploads playlist
  const videoIds = [];
  let pageToken = "";
  while (videoIds.length < 350) {
    const url = `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${uploadsPl}&maxResults=50${pageToken ? `&pageToken=${pageToken}` : ""}`;
    const r = await fetch(url, { headers });
    const d = await r.json();
    if (!r.ok) throw new Error(`Uploads list failed: ${JSON.stringify(d)}`);
    for (const item of d.items || []) {
      videoIds.push(item.contentDetails.videoId);
    }
    if (!d.nextPageToken) break;
    pageToken = d.nextPageToken;
  }

  // 3. Batch fetch video snippet, statistics, contentDetails, status (50/call)
  const videos = [];
  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50).join(",");
    const r = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails,status&id=${batch}`,
      { headers }
    );
    const d = await r.json();
    if (!r.ok) throw new Error(`Videos batch failed: ${JSON.stringify(d)}`);
    for (const v of d.items || []) {
      const desc = v.snippet.description || "";
      const durSec = parseDurationSec(v.contentDetails.duration);
      const isShort = durSec <= 60 && (/#shorts/i.test(v.snippet.title) || /#shorts/i.test(desc));
      videos.push({
        id: v.id,
        title: v.snippet.title,
        publishedAt: v.snippet.publishedAt,
        privacy: v.status.privacyStatus,
        durSec,
        isShort,
        views: Number(v.statistics.viewCount || 0),
        likes: Number(v.statistics.likeCount || 0),
        comments: Number(v.statistics.commentCount || 0),
        hasChapters: /(?:^|\n)00?:00\s/.test(desc),
        hasAcademyUrl: /academy\.fintekpro\.com/i.test(desc),
        hasPartnerUrl: /partner\.fintekpro\.com/i.test(desc),
        hasQuizCta: /comment\s+a\s*,?\s*b/i.test(desc) || /practice\s+mcq/i.test(desc),
        hasCaptions: v.contentDetails.caption === "true",
        tagsCount: (v.snippet.tags || []).length,
        categoryId: v.snippet.categoryId,
      });
    }
  }

  // 4. Playlists audit
  const plRes = await fetch("https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails,status&mine=true&maxResults=50", { headers });
  const plJson = await plRes.json();
  const playlists = (plJson.items || []).map((p) => ({
    id: p.id,
    title: p.snippet.title,
    privacy: p.status.privacyStatus,
    itemCount: p.contentDetails.itemCount,
  }));

  const publicVids = videos.filter((v) => v.privacy === "public");
  const unlistedVids = videos.filter((v) => v.privacy === "unlisted");
  const privateVids = videos.filter((v) => v.privacy === "private");
  const shortsVids = publicVids.filter((v) => v.isShort);
  const longVids = publicVids.filter((v) => !v.isShort);

  const totalViews = publicVids.reduce((a, v) => a + v.views, 0);
  const totalLikes = publicVids.reduce((a, v) => a + v.likes, 0);
  const totalComments = publicVids.reduce((a, v) => a + v.comments, 0);

  const topByViews = [...publicVids].sort((a, b) => b.views - a.views).slice(0, 12);
  const zeroViewCount = publicVids.filter((v) => v.views === 0).length;
  const under10Views = publicVids.filter((v) => v.views < 10).length;
  const withAcademyUrl = publicVids.filter((v) => v.hasAcademyUrl).length;
  const withPartnerUrl = publicVids.filter((v) => v.hasPartnerUrl).length;
  const withChapters = publicVids.filter((v) => v.hasChapters).length;
  const withCaptions = publicVids.filter((v) => v.hasCaptions).length;
  const withComments = publicVids.filter((v) => v.comments > 0).length;
  const avgDurSec = Math.round(longVids.reduce((a, v) => a + v.durSec, 0) / Math.max(1, longVids.length));

  // Group by series/prefix
  const bySeries = {};
  for (const v of publicVids) {
    const m = v.title.match(/NISM\s+Series\s+([A-Z0-9-]+)/i) || v.title.match(/(IRDAI|CFP|FRM|Series\s+V-D)/i);
    const key = m ? m[0].toUpperCase() : "OTHER";
    if (!bySeries[key]) bySeries[key] = { count: 0, views: 0, likes: 0, comments: 0 };
    bySeries[key].count++;
    bySeries[key].views += v.views;
    bySeries[key].likes += v.likes;
    bySeries[key].comments += v.comments;
  }

  const report = {
    auditedAt: new Date().toISOString(),
    channel: {
      id: ch.id,
      title: ch.snippet.title,
      customUrl: ch.snippet.customUrl,
      subscribers: Number(ch.statistics.subscriberCount || 0),
      channelTotalViews: Number(ch.statistics.viewCount || 0),
      videoCount: Number(ch.statistics.videoCount || 0),
      keywords: ch.brandingSettings?.channel?.keywords || "",
      descriptionLen: (ch.snippet.description || "").length,
    },
    inventory: {
      fetched: videos.length,
      public: publicVids.length,
      unlisted: unlistedVids.length,
      private: privateVids.length,
      shorts: shortsVids.length,
      longForm: longVids.length,
      avgLongFormDurationSec: avgDurSec,
      playlistsCount: playlists.length,
    },
    engagementAndFunnel: {
      sumPublicViews: totalViews,
      avgViewsPerPublicVideo: Number((totalViews / Math.max(1, publicVids.length)).toFixed(2)),
      totalLikes,
      totalComments,
      videosWithZeroViews: zeroViewCount,
      videosUnder10Views: under10Views,
      videosWithComments: withComments,
      videosWithChapters: withChapters,
      videosWithCaptions: withCaptions,
      videosWithAcademyDomainCta: withAcademyUrl,
      videosWithLegacyPartnerCta: withPartnerUrl,
    },
    bySeries,
    topByViews,
    playlists,
  };

  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(JSON.stringify({ event: "YT_AUDIT_ERROR", message: err.message || String(err) }));
  process.exit(1);
});
