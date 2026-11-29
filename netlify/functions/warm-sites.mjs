/**
 * Scheduled function: every 4 minutes, requests the URLs listed in WARM_PATHS so the server functions
 * behind them stay warm (and, where the URL reads from the database, the database stays active).
 *
 * Environment variable (Project configuration → Environment variables):
 *   WARM_PATHS  required. JSON object: host → path, or host → list of paths, all requested over https.
 *               e.g. {"xclipping.ro":"/api/health","alexjungean.com":["/.netlify/functions/contact"]}
 *
 * Only the listed sites are pinged: no Netlify API call, no access token. Static pages (for example a
 * prerendered /login) are answered from Netlify's durable or edge cache and never start the site's
 * function, so list paths that reach the function, such as an API route. A 404 or 405 produced by the
 * function still counts as a successful ping. Each Netlify function is a separate instance: list one
 * path per function you want warm.
 *
 * One request is made per listed path. No login is performed, no credentials are sent and the
 * returned page is never parsed: links in it are not opened. Only an HTTP redirect answered by the site
 * itself is followed. Each log line says who answered, from the cache-status response header: the cache,
 * the function, or unknown (no header, possibly middleware).
 */

const REQUEST_TIMEOUT_MS = 20_000; // scheduled functions are stopped after 30 s
const HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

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

/** Reads WARM_PATHS into https targets; invalid entries are reported and skipped. */
function readTargets(raw) {
  if (!raw) return { targets: [], problems: ["WARM_PATHS is not set: nothing was warmed"] };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { targets: [], problems: ["WARM_PATHS is not valid JSON: nothing was warmed"] };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { targets: [], problems: ["WARM_PATHS must be a JSON object of host → path: nothing was warmed"] };
  }
  const targets = [];
  const problems = [];
  for (const [host, value] of Object.entries(parsed)) {
    const paths = Array.isArray(value) ? value : [value];
    if (!HOST.test(host)) {
      problems.push(`WARM_PATHS: skipped "${host}", not a host name`);
      continue;
    }
    for (const path of paths) {
      if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
        problems.push(`WARM_PATHS: skipped ${host} → ${JSON.stringify(path)}, a path must start with /`);
        continue;
      }
      targets.push({ origin: `https://${host.toLowerCase()}`, path });
    }
  }
  return { targets, problems };
}

export default async function handler() {
  const { targets, problems } = readTargets(process.env.WARM_PATHS);
  for (const problem of problems) console.error(problem);
  if (!targets.length) return;

  const lines = await Promise.all(targets.map((target) => warm(target.origin, target.path)));
  const sites = new Set(targets.map((target) => target.origin)).size;
  console.log(`Warmed ${targets.length} paths on ${sites} sites:\n${lines.join("\n")}`);
}

export const config = { schedule: "*/4 * * * *" };
