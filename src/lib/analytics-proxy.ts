import { z } from "zod";
import { ACTIONS, SITE_HOST, WEBSITE_ID } from "./analytics-config";

const UMAMI = "https://olaf-mv3.vercel.app";
const TRACKER = "/x.js";
const COLLECT = "/d";
const MAX_BYTES = 16_384;
const hosts = new Set([SITE_HOST, `www.${SITE_HOST}`]);

// Cloudflare can provide a category even when botManagement is unavailable.
// Only match known automated uses. A missing or unfamiliar category is inconclusive.
const automatedCategories = new Set([
  "Search Engine Crawler", "Search Engine Optimization", "Search", "SEO",
  "AI Crawler", "AI Search", "Training", "Archiver", "Feed Fetcher",
  "Page Preview", "Social / Link Preview", "Monitoring & Analytics", "Monitoring & Operations",
]);

// Some crawlers render JavaScript while presenting as mobile or desktop Chrome.
// Match a whole, explicit crawler product token, never the browser or device.
const crawlerProducts = new Set([
  "googlebot", "googlebot-image", "googlebot-news", "googlebot-video",
  "bingbot", "duckduckbot", "baiduspider", "baiduspider-render", "applebot", "yandexbot",
  "meta-webindexer", "meta-externalagent", "facebookexternalhit", "twitterbot", "linkedinbot",
  "gptbot", "oai-searchbot", "claudebot", "ahrefsbot", "semrushbot",
]);

function identifiesAsCrawler(agent: string) {
  return agent.toLowerCase().split(/[\s();]+/).some(token => {
    const product = token.replace(/\/\d[\w.-]*$/, "");
    return crawlerProducts.has(product);
  });
}

// Scrapers run on cloud servers whatever browser and screen they claim; people browse
// from home, mobile and office networks. ASNs, plus a name check for the long tail.
// Deliberately not listed: the Cloudflare, Akamai CDN and Fastly networks that carry
// iCloud Private Relay and WARP users.
const hostingAsns = new Set([
  16509, 14618, 8987, // Amazon
  15169, 396982, 19527, // Google Cloud
  8075, 8068, // Microsoft Azure
  14061, // DigitalOcean
  24940, 213230, // Hetzner
  16276, // OVH
  63949, // Akamai (Linode)
  20473, // Vultr
  31898, // Oracle Cloud
  45102, 37963, // Alibaba
  132203, 45090, // Tencent
  51167, // Contabo
  12876, // Scaleway
  60781, 28753, // Leaseweb
  9009, // M247
  212238, 60068, // Datacamp / CDN77
  8560, // IONOS
  47583, // Hostinger
  36352, // ColoCrossing
  62240, // Clouvider
  197540, // netcup
  136907, // Huawei Cloud
]);
const hostingName = /hosting|data ?cent(er|re)|\bvps\b/i;

function isDataCentre(cf?: IncomingRequestCfProperties) {
  return hostingAsns.has(Number(cf?.asn)) || hostingName.test(String(cf?.asOrganization ?? ""));
}

// Build a fresh event. Never forward client-supplied identity, timestamps,
// device overrides, arbitrary event data or untrusted forwarding headers.
const schema = z.object({
  type: z.literal("event"),
  payload: z.object({
    website: z.literal(WEBSITE_ID),
    hostname: z.string(),
    url: z.string().min(1),
    referrer: z.string().optional(),
    language: z.string().optional(),
    screen: z.string().optional(),
    title: z.string().optional(),
    name: z.enum(ACTIONS).optional(),
  }),
});

async function readEvent(request: Request) {
  if (!request.body || Number(request.headers.get("content-length")) > MAX_BYTES) return;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      return;
    }
    body += decoder.decode(value, { stream: true });
  }
  return schema.safeParse(JSON.parse(body + decoder.decode())).data;
}

type Outcome = "accepted" | "filtered" | "invalid" | "failed";

function count(outcome: Outcome, reason: string, status?: number) {
  // Workers Logs can count these by outcome/reason. No IPs, paths, or event bodies.
  const entry = { component: "portfolio-analytics", outcome, reason, status };
  if (outcome === "failed") console.error(entry);
  else console.log(entry);
}

function skip(reason: string, outcome: "filtered" | "invalid" = "invalid") {
  count(outcome, reason);
  return Response.json({});
}

async function collect(request: Request, url: URL, secret?: string) {
  const cf = request.cf as IncomingRequestCfProperties | undefined;
  if (cf?.botManagement?.verifiedBot === true) return skip("verified_bot", "filtered");
  const category = cf?.verifiedBotCategory;
  if (typeof category === "string" && automatedCategories.has(category)) {
    return skip("verified_category", "filtered");
  }
  if (identifiesAsCrawler(request.headers.get("user-agent") ?? "")) {
    return skip("crawler_product", "filtered");
  }
  if (isDataCentre(cf)) return skip("data_centre", "filtered");

  const origin = request.headers.get("origin");
  if (origin && origin !== "null" && origin !== url.origin) return skip("origin");
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return skip("content_type");
  }

  let event;
  try {
    event = await readEvent(request);
    if (!event || event.payload.hostname !== url.hostname) return skip("payload");
    const page = new URL(event.payload.url, url);
    if (page.origin !== url.origin) return skip("url");
    if (page.pathname === "/proxy-test") return skip("test", "filtered");
  } catch {
    return skip("malformed");
  }

  const headers = new Headers({ "content-type": "application/json" });
  if (secret) headers.set("x-portfolio-proxy", secret);
  for (const name of ["accept-language", "user-agent", "x-umami-cache"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-umami-client-ip", ip);
  if (cf?.country) headers.set("x-umami-client-country", cf.country);
  if (cf?.regionCode) headers.set("x-umami-client-region", cf.regionCode);
  if (cf?.city) headers.set("x-umami-client-city", encodeURIComponent(cf.city));

  // Workers only support manual or follow. Never follow redirects with the credential.
  const upstream = await fetch(UMAMI + COLLECT, {
    method: "POST",
    headers,
    body: JSON.stringify(event),
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  if (!upstream.ok) return failed("collector_http", upstream.status);
  const result = await upstream.json<{ cache?: string; beep?: string }>();
  if (result?.beep === "boop") return skip("umami_bot", "filtered");
  if (typeof result?.cache !== "string" || !result.cache) return failed("collector_response");
  count("accepted", event.payload.name ?? "pageview");
  return Response.json({ cache: result.cache });
}

function failed(reason: string, status?: number) {
  count("failed", reason, status);
  return new Response(null, { status: 502, headers: { "cache-control": "no-store" } });
}

async function tracker() {
  const upstream = await fetch(UMAMI + TRACKER, {
    cf: { cacheTtlByStatus: { "200-299": 3600, "300-599": 0 }, cacheEverything: true },
    signal: AbortSignal.timeout(5000),
  });
  if (!upstream.ok || !/javascript|ecmascript/i.test(upstream.headers.get("content-type") ?? "")) {
    return failed("tracker_response", upstream.status);
  }
  return new Response(upstream.body, {
    headers: { "content-type": "application/javascript; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}

// Health check without a synthetic pageview or visitor.
async function checkCollector(secret?: string) {
  if (!secret) return failed("binding_missing");
  const response = await fetch(UMAMI + COLLECT, {
    method: "HEAD",
    headers: { "x-portfolio-proxy": secret },
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
  });
  if (response.status !== 204) return failed("collector_check", response.status);
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}

/** The proxy never handles page requests. All checks are local to the two analytics endpoints. */
export function analyticsProxy(request: Request, secret?: string): Promise<Response> | undefined {
  const url = new URL(request.url);
  const script = url.pathname === TRACKER && request.method === "GET";
  const check = url.pathname === COLLECT && request.method === "HEAD";
  if (!script && !check && !(url.pathname === COLLECT && request.method === "POST")) return;
  if (url.protocol !== "https:" || url.port || !hosts.has(url.hostname)) {
    return Promise.resolve(new Response(null, { status: 204 }));
  }
  if (check) return checkCollector(secret).catch(() => failed("collector_check"));
  return (script ? tracker() : collect(request, url, secret)).catch(() =>
    failed(script ? "tracker_unavailable" : "collector_unavailable")
  );
}
