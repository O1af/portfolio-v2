// First-party proxy for the self-hosted Umami instance. The tracker is served from
// /x.js (always the latest build, cached briefly) and posts to /d, which forwards to
// Umami with the visitor's IP and location, except for traffic from data centres.
// Real people browse from home, mobile and office networks; the scrapers inflating
// the stats run on cloud servers, whatever browser and screen they claim to have.

const UMAMI = "https://olaf-mv3.vercel.app";
export const TRACKER_PATH = "/x.js";
export const COLLECT_PATH = "/d";

// Cloud and hosting networks (ASNs), plus a name check for the long tail. Deliberately
// not listed: the Cloudflare, Akamai CDN and Fastly networks that carry iCloud Private Relay
// and WARP users.
const HOSTING_ASNS = new Set([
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
const HOSTING_NAME = /hosting|data ?cent(er|re)|\bvps\b/i;

type CfProps = { asn?: number; asOrganization?: string; country?: string; regionCode?: string; city?: string };

const isDataCentre = (cf: CfProps) =>
  (cf.asn !== undefined && HOSTING_ASNS.has(cf.asn)) || HOSTING_NAME.test(cf.asOrganization ?? "");

async function collect(request: Request): Promise<Response> {
  const cf = (request.cf ?? {}) as CfProps;
  if (isDataCentre(cf)) {
    console.log("analytics: dropped data-centre hit", { asn: cf.asn, org: cf.asOrganization, country: cf.country });
    // Answer like Umami does, so nothing looks different to the sender.
    return Response.json({});
  }

  // Cloudflare strips its own client-IP and location headers from a Worker's outbound
  // requests, so pass them as Umami's x-umami-client-* headers (trusted via
  // TRUST_CLIENT_HEADERS on the Umami deployment).
  const headers = new Headers({
    "content-type": "application/json",
    "user-agent": request.headers.get("user-agent") ?? "",
    "x-umami-client-ip": request.headers.get("cf-connecting-ip") ?? "",
    "x-umami-client-country": cf.country ?? "",
    "x-umami-client-region": cf.regionCode ?? "",
    "x-umami-client-city": encodeURIComponent(cf.city ?? ""),
  });
  for (const name of ["accept-language", "x-umami-cache"]) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  const upstream = await fetch(UMAMI + COLLECT_PATH, { method: "POST", headers, body: request.body });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
  });
}

async function tracker(): Promise<Response> {
  const upstream = await fetch(UMAMI + TRACKER_PATH, { cf: { cacheTtl: 3600, cacheEverything: true } });
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

/** Handles the analytics paths; returns undefined for everything else. */
export function analyticsProxy(request: Request): Promise<Response> | undefined {
  const { pathname } = new URL(request.url);
  if (pathname === COLLECT_PATH && request.method === "POST") return collect(request);
  if (pathname === TRACKER_PATH && request.method === "GET") return tracker();
}
