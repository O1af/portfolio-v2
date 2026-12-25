import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { analyticsProxy } from "./analytics-proxy";
import { SITE_HOST, WEBSITE_ID } from "./analytics-config";

const origin = "https://" + SITE_HOST;
const payload = { website: WEBSITE_ID, hostname: SITE_HOST, url: origin + "/food/place/example" };
const upstream = vi.fn<typeof fetch>();

function send(fields = {}, cf = {}, headers = {}, body?: string) {
  const request = new Request(origin + "/d", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: body ?? JSON.stringify({ type: "event", payload: { ...payload, ...fields } }),
  });
  return analyticsProxy(Object.assign(request, { cf }), "worker-only")!;
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", upstream.mockReset().mockImplementation(async () => Response.json({ cache: "ok" })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it.each([
  {},
  { asn: 13335, asOrganization: "Cloudflare, Inc." },
  { asn: 7922, asOrganization: "Comcast", botManagement: { score: 1, verifiedBot: false } },
  { botManagement: { corporateProxy: true, score: 1 } },
])("counts privacy browsers, iCloud Relay and brief visits without an interaction %j", async cf => {
  const res = await send({ screen: "375x812" }, cf, { "user-agent": "Android", origin: "null" });
  expect(await res.json()).toEqual({ cache: "ok" });
  expect(upstream).toHaveBeenCalledOnce();
});

it.each([
  { asn: 16509, asOrganization: "Amazon.com, Inc." },
  { asn: 396982, asOrganization: "Google LLC" },
  { asn: 64500, asOrganization: "Example Hosting Ltd" },
  { asn: 64500, asOrganization: "Example Data Center" },
])("excludes data-centre traffic from analytics only %j", async cf => {
  expect(await (await send({}, cf)).json()).toEqual({});
  expect(console.log).toHaveBeenCalledWith(expect.objectContaining({
    outcome: "filtered", reason: "data_centre",
  }));
  expect(analyticsProxy(Object.assign(new Request(origin + "/food"), { cf }))).toBeUndefined();
  expect(upstream).not.toHaveBeenCalled();
});

it("excludes confirmed bots from analytics only", async () => {
  const cf = { botManagement: { verifiedBot: true } };
  expect(await (await send({}, cf)).json()).toEqual({});
  expect(console.log).toHaveBeenCalledWith(expect.objectContaining({ reason: "verified_bot" }));
  expect(analyticsProxy(Object.assign(new Request(origin + "/food"), { cf }))).toBeUndefined();
  expect(upstream).not.toHaveBeenCalled();
});

it.each(["Search Engine Crawler", "Page Preview", "AI Crawler"])(
  "uses Cloudflare's %s category without a botManagement object",
  async verifiedBotCategory => {
    const cf = { verifiedBotCategory };
    await send({}, cf, { "user-agent": "Mozilla/5.0 Chrome/158.0 Mobile Safari/537.36" });
    expect(console.log).toHaveBeenCalledWith(expect.objectContaining({
      outcome: "filtered", reason: "verified_category",
    }));
    expect(upstream).not.toHaveBeenCalled();
    expect(analyticsProxy(Object.assign(new Request(origin + "/food/place/example"), { cf }))).toBeUndefined();
  },
);

it.each([
  "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) Chrome/158 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  "Mozilla/5.0 (Windows NT 10.0) Chrome/145 Safari/537.36 (compatible; meta-webindexer/1.1 (+https://developers.facebook.com/))",
  "Mozilla/5.0 (Macintosh) Chrome/145 (compatible; Meta-ExternalAgent/1.1)",
  "Mozilla/5.0 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  "Mozilla/5.0 (compatible; Baiduspider-render/2.0; +http://www.baidu.com/search/spider.html)",
  "DuckDuckBot/1.0; (+http://duckduckgo.com/duckduckbot.html)",
])("skips pageviews and actions for an explicit crawler product %s", async agent => {
  const headers = { "user-agent": agent };
  expect(await (await send({}, {}, headers)).json()).toEqual({});
  await send({ name: "engaged" }, {}, headers);
  expect(upstream).not.toHaveBeenCalled();
  expect(console.log).toHaveBeenCalledWith(expect.objectContaining({
    outcome: "filtered", reason: "crawler_product",
  }));
  expect(analyticsProxy(new Request(origin + "/blog/hops-pipeline-simulator", { headers }))).toBeUndefined();
  expect(analyticsProxy(new Request(origin + "/robots.txt", { headers }))).toBeUndefined();
});

it.each([
  "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) Chrome/158 Mobile Safari/537.36",
  "Mozilla/5.0 (iPhone) CriOS/159.0 Mobile Safari/604.1",
  "Mozilla/5.0 (Windows NT 10.0) Chrome/145 Safari/537.36",
  "Mozilla/5.0 [FBAN/FB4A;FBAV/500] Instagram 350.0",
  "Mozilla/5.0 (compatible; NotGooglebot/2.1; LinkedInBotanist/1.0)",
  "Mozilla/5.0 HeadlessChrome/158.0",
  "",
])("keeps ambiguous browsers and lookalike names %s", async agent => {
  const res = await send({ referrer: "https://example.org/Googlebot/2.1" },
    { verifiedBotCategory: "Other", asn: 7922, botManagement: { score: 1 } },
    { "user-agent": agent, "verifiedBotCategory": "Search Engine Crawler" });
  expect(await res.json()).toEqual({ cache: "ok" });
  expect(upstream).toHaveBeenCalledOnce();
});

it("rebuilds identity and permits only supported fields", async () => {
  await send({ ip: "bogus", name: "photo_open", userAgent: "bogus", data: { private: 1 } },
    { country: "US", city: "Montréal" },
    { "cf-connecting-ip": "192.0.2.1", "x-umami-client-ip": "bogus", "x-portfolio-proxy": "bogus", "x-umami-cache": "previous" });
  const init = upstream.mock.calls[0][1]!;
  const headers = new Headers(init.headers);
  expect(headers.get("x-umami-client-ip")).toBe("192.0.2.1");
  expect(headers.get("x-umami-client-city")).toBe(encodeURIComponent("Montréal"));
  expect(headers.get("x-portfolio-proxy")).toBe("worker-only");
  expect(headers.get("x-umami-cache")).toBe("previous");
  expect(JSON.parse(String(init.body)).payload).toEqual({ ...payload, name: "photo_open" });
  expect(JSON.stringify(vi.mocked(console.log).mock.calls)).not.toMatch(/192\.0|worker-only|example/);
});

it("ignores invalid event sources and test hits", async () => {
  for (const fields of [{ website: "wrong" }, { hostname: "invalid" }, { url: "//invalid/" },
    { name: "fake" }, { url: "/proxy-test" }, { title: "x".repeat(17000) }]) await send(fields);
  await send({}, {}, { origin: "https://invalid.example" });
  await send({}, {}, {}, "{");
  expect(upstream).not.toHaveBeenCalled();
});

it("keeps both endpoints silent outside production", async () => {
  for (const base of ["http://localhost:3000", "https://preview.workers.dev"]) {
    expect((await analyticsProxy(new Request(base + "/x.js")))?.status).toBe(204);
    expect((await analyticsProxy(new Request(base + "/d", { method: "POST" })))?.status).toBe(204);
  }
  expect(upstream).not.toHaveBeenCalled();
});

it("records outages without leaking upstream responses", async () => {
  upstream.mockRejectedValueOnce(new Error("unavailable")).mockResolvedValueOnce(new Response("internal", { status: 403 }));
  expect((await send()).status).toBe(502);
  expect(await (await send()).text()).toBe("");
  expect(console.error).toHaveBeenCalledTimes(2);
});

it("can check proxy authentication without sending a tracking event", async () => {
  upstream.mockResolvedValueOnce(new Response(null, { status: 204 }));
  const res = await analyticsProxy(new Request(origin + "/d", { method: "HEAD" }), "test");
  expect(res?.status).toBe(204);
  expect(upstream.mock.calls[0][1]?.method).toBe("HEAD");
  expect(upstream.mock.calls[0][1]?.body).toBeUndefined();
});

it("never follows redirects with the Worker credential", async () => {
  upstream.mockImplementation(async () => Response.redirect("https://example.org/", 307));
  expect((await send()).status).toBe(502);
  const check = await analyticsProxy(new Request(origin + "/d", { method: "HEAD" }), "test");
  expect(check?.status).toBe(502);
  expect(upstream.mock.calls.map(([, init]) => init?.redirect)).toEqual(["manual", "manual"]);
});
