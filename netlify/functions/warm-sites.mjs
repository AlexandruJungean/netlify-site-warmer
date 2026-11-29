/**
 * Scheduled function: every 4 minutes, requests one URL on every site of this Netlify account so
 * their server functions stay warm (and, where the URL reads from the database, the database stays active).
 *
 * Environment variables (Site configuration → Environment variables):
 *   NETLIFY_API_TOKEN  required. Personal access token, used only to list the account's sites.
 *   WARM_PATH          optional. Path requested on every site. Default: / (the home page)
 *   WARM_PATHS         optional. JSON with per-host paths, e.g. {"xclipping.ro":"/api/health"}
 *   WARM_EXCLUDE       optional. Comma-separated hosts to skip, e.g. old.example.com,test.example.com
 *
 * Static pages (for example a prerendered /login) are answered from Netlify's durable or edge cache and
 * never start the site's function. Pick, in WARM_PATHS, paths that reach the function, such as an API
 * route. A 404 produced by the function still counts as a successful ping.
 *
 * Exactly one request is made per site. No login is performed, no credentials are stored and the
 * returned page is never parsed: links in it are not opened. Only an HTTP redirect answered by the site
 * itself is followed. Each log line says who answered, from the cache-status response header: the cache,
 * the function, or unknown (no header, possibly middleware).
 */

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
  return {
    status: response.status,
    ms: Date.now() - started,
    landed: response.redirected ? ` (redirected to ${landed.host}${landed.pathname})` : "",
    source: answeredBy(response.headers.get("cache-status")),
  };
}

/** Reads the cache-status header to tell whether the site's function was reached. */
function answeredBy(cacheStatus) {
  if (cacheStatus === null) return "necunoscut (posibil middleware)";
  if (cacheStatus.includes('"Netlify Durable"; hit') || cacheStatus.includes('"Netlify Edge"; hit')) {
    return "CACHE (funcția nu a fost atinsă)";
  }
  return "funcție";
}

async function warm(origin, path) {
  try {
    const result = await request(new URL(path, origin));
    return `${origin}${path} -> ${result.status} ${result.source}${result.landed} in ${result.ms} ms`;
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
  const pathByHost = parseJson(process.env.WARM_PATHS, {});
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
