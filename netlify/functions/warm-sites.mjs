/**
 * Scheduled function: every 4 minutes, requests one URL on every site of this Netlify account so
 * their server functions stay warm (and, where the URL reads from the database, the database stays active).
 *
 * Environment variables (Site configuration → Environment variables):
 *   NETLIFY_API_TOKEN  required. Personal access token, used only to list the account's sites.
 *   WARM_PATH          optional. Path requested on every site. Default: / (the home page)
 *   WARM_PATHS         optional. JSON with per-host paths; added to, and overriding, SITE_PATHS below
 *   WARM_EXCLUDE       optional. Comma-separated hosts to skip, e.g. old.example.com,test.example.com
 *
 * Exactly one page is requested per site. No login is performed, no credentials are stored and the
 * returned page is never parsed: links in it are not opened. Only an HTTP redirect answered by the site
 * itself is followed. If a custom path does not exist on a site (404), the home page is requested instead.
 */

/** Sites whose page to request is not the home page: apps with a login go straight to the login page. */
const SITE_PATHS = {
  "crm.ymiyba.com": "/login",
  "xclipping.ro": "/login",
  // facturare.alexjungean.com: the home page is the login form, so the default "/" already covers it.
};

const API = "https://api.netlify.com/api/v1";
const PER_PAGE = 100;
const REQUEST_TIMEOUT_MS = 20_000; // scheduled functions are stopped after 30 s

async function listSites(token) {
  const sites = [];
  for (let page = 1; page <= 20; page += 1) {
    const response = await fetch(`${API}/sites?per_page=${PER_PAGE}&page=${page}`, {
      headers: { Authorization: `Bearer ${token}`, "User-Agent": "site-warmer" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error(`Netlify API answered ${response.status} when listing sites`);
    const batch = await response.json();
    sites.push(...batch);
    if (batch.length < PER_PAGE) break;
  }
  return sites;
}

async function request(url) {
  const started = Date.now();
  // A unique query string keeps the CDN from answering out of its cache, so the request reaches the function.
  const target = new URL(url);
  target.searchParams.set("warm", String(started));
  const response = await fetch(target, {
    headers: { "User-Agent": "site-warmer", "Cache-Control": "no-cache" },
    redirect: "follow",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await response.arrayBuffer().catch(() => undefined);
  const landed = new URL(response.url || target);
  return { status: response.status, ms: Date.now() - started, landed: response.redirected ? ` (redirected to ${landed.host}${landed.pathname})` : "" };
}

async function warm(origin, path) {
  try {
    let result = await request(new URL(path, origin));
    let used = path;
    if (result.status === 404 && path !== "/") {
      result = await request(new URL("/", origin));
      used = "/ (fallback)";
    }
    return `${origin}${used === path ? path : " " + used} -> ${result.status}${result.landed} in ${result.ms} ms`;
  } catch (error) {
    return `${origin}${path} -> FAILED: ${error.name === "TimeoutError" ? "timeout" : error.message}`;
  }
}

function parseJson(value, fallback) {
  try {
    return value ? JSON.parse(value) : fallback;
  } catch {
    console.error("WARM_PATHS is not valid JSON; ignoring it");
    return fallback;
  }
}

export default async function handler() {
  const token = process.env.NETLIFY_API_TOKEN;
  if (!token) {
    console.error("NETLIFY_API_TOKEN is not set: nothing was warmed");
    return;
  }

  const defaultPath = process.env.WARM_PATH || "/";
  const pathByHost = { ...SITE_PATHS, ...parseJson(process.env.WARM_PATHS, {}) };
  const excluded = new Set((process.env.WARM_EXCLUDE || "").split(",").map((host) => host.trim().toLowerCase()).filter(Boolean));
  const ownSiteId = process.env.SITE_ID;

  const sites = await listSites(token);
  const targets = [];
  for (const site of sites) {
    const origin = site.ssl_url || site.url;
    if (!origin || site.id === ownSiteId) continue; // never pings itself
    const host = new URL(origin).host.toLowerCase();
    if (excluded.has(host)) continue;
    targets.push({ origin: origin.replace(/\/$/, ""), path: pathByHost[host] || defaultPath });
  }

  const lines = await Promise.all(targets.map((target) => warm(target.origin, target.path)));
  console.log(`Warmed ${targets.length} of ${sites.length} sites:\n${lines.join("\n")}`);
}

export const config = { schedule: "*/4 * * * *" };
