import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";

const stateDir = ".indexnow";
const currentPath = `${stateDir}/current.json`;
const previousPath = `${stateDir}/previous.json`;
const buildDir = ".cloudflare/output/v1/workers/default/assets";
const sitemapPath = `${buildDir}/sitemap.xml`;
// The fingerprints ship with the site, so the next deploy diffs against what is
// actually live. CI caches expire after a week without use; the live site doesn't.
const publishedPath = "indexnow.json";
const digest = (value) => createHash("sha256").update(value).digest("hex");

export function sitemapUrls(xml, host) {
  const dom = new JSDOM(xml, { contentType: "text/xml" });
  try {
    return [...new Set([...dom.window.document.querySelectorAll("url > loc")].map((el) => {
      const url = new URL(el.textContent.trim());
      if (url.protocol !== "https:" || url.host !== host || url.search || url.hash) {
        throw new Error(`Unexpected sitemap URL: ${url}`);
      }
      return url.href;
    }))].sort();
  } finally {
    dom.window.close();
  }
}

/** Ignore CSS classes, asset bundle hashes and hydration scripts. Track actual
 * page text, destinations, photos and search metadata instead. */
export function pageFingerprint(html, url) {
  const dom = new JSDOM(html);
  try {
    const doc = dom.window.document;
    if (/\bnoindex\b/i.test(doc.querySelector('meta[name="robots"]')?.content ?? "")) {
      throw new Error(`Sitemap contains a noindex page: ${url}`);
    }
    const canonical = doc.querySelector('link[rel="canonical"]')?.getAttribute("href");
    if (!canonical || new URL(canonical).href !== url) {
      throw new Error(`Missing or mismatched canonical: ${url}`);
    }
    const main = doc.querySelector("main");
    if (!main) throw new Error(`No main content: ${url}`);
    main.querySelectorAll("script, style").forEach((el) => el.remove());
    return digest(JSON.stringify({
      title: doc.title,
      description: doc.querySelector('meta[name="description"]')?.content ?? "",
      text: main.textContent.replace(/\s+/g, " ").trim(),
      links: [...main.querySelectorAll("a[href]")].map((el) => el.getAttribute("href")),
      images: [...main.querySelectorAll("img")].map((el) =>
        ["src", "srcset", "alt"].map((attr) => el.getAttribute(attr))),
      structuredData: [...doc.querySelectorAll('script[type="application/ld+json"]')]
        .map((el) => JSON.parse(el.textContent)),
    }));
  } finally {
    dom.window.close();
  }
}

export function changedUrls(current, previous) {
  if (!previous) return []; // First deployment establishes a baseline.
  if (previous.version !== 1 || previous.host !== current.host || !previous.pages) {
    throw new Error("Invalid IndexNow baseline; refusing to submit unrelated URLs.");
  }
  return [...new Set([
    ...Object.keys(current.pages).filter((url) => current.pages[url] !== previous.pages[url]),
    ...Object.keys(previous.pages).filter((url) => !(url in current.pages)),
  ])].sort();
}

async function config() {
  const value = JSON.parse(await fs.readFile("indexnow.config.json", "utf8"));
  if (!/^[a-z0-9-]{8,128}$/i.test(value.key) || value.host !== "olafdsouza.com") {
    throw new Error("Invalid IndexNow configuration.");
  }
  return value;
}

async function prepare() {
  const { host, key } = await config();
  const xml = await fs.readFile(sitemapPath, "utf8");
  const pages = {};
  for (const url of sitemapUrls(xml, host)) {
    const pathname = decodeURIComponent(new URL(url).pathname);
    const filename = pathname === "/" ? "index.html" : `${pathname.slice(1)}.html`;
    const html = await fs.readFile(path.join(buildDir, filename), "utf8");
    pages[url] = pageFingerprint(html, url);
  }
  const builtKey = await fs.readFile(`${buildDir}/${key}.txt`, "utf8");
  if (builtKey.trim() !== key) throw new Error("Key file is missing from the build.");
  const current = JSON.stringify({ version: 1, host, sitemapHash: digest(xml), pages });
  await fs.mkdir(stateDir, { recursive: true });
  await fs.writeFile(currentPath, current);
  await fs.writeFile(path.join(buildDir, publishedPath), current);
  await fs.rm(previousPath, { force: true });
  const live = await liveBaseline(host);
  if (live) await fs.writeFile(previousPath, JSON.stringify(live));
  console.log(`Prepared IndexNow fingerprints for ${Object.keys(pages).length} indexable pages${live ? "" : " (no live baseline yet)"}.`);
}

/** Reads the fingerprints of the deployment that is live now, before it is replaced. */
async function liveBaseline(host) {
  const response = await fetch(`https://${host}/${publishedPath}?indexnow=${Date.now()}`, {
    cache: "no-store", signal: AbortSignal.timeout(30000),
  });
  if (response.status === 404) return undefined;
  if (!response.ok) throw new Error(`Could not read the live IndexNow baseline (HTTP ${response.status}).`);
  return response.json();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Waits (up to a minute) for a new deployment to reach the edge: its key and sitemap must be the ones served. */
export async function waitUntilLive({ host, keyLocation, key, sitemapHash }, fetcher = fetch, pause = sleep) {
  const read = async (url) => {
    const response = await fetcher(`${url}?indexnow=${Date.now()}`, { cache: "no-store", signal: AbortSignal.timeout(30000) });
    return response.ok ? response.text() : undefined;
  };
  const problem = async () => {
    const [liveKey, sitemap] = await Promise.all([read(keyLocation), read(`https://${host}/sitemap.xml`)]);
    if (liveKey?.trim() !== key) return "Production IndexNow key verification failed.";
    if (sitemap === undefined || digest(sitemap) !== sitemapHash) return "Production sitemap does not match this build.";
  };
  for (let attempt = 1; ; attempt++) {
    const message = await problem().catch((error) => `Could not reach production: ${error.message}`);
    if (!message) return;
    if (attempt === 12) throw new Error(message);
    await pause(5000);
  }
}

export async function submitBatch(payload, fetcher = fetch, pause = sleep) {
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await fetcher("https://api.indexnow.org/indexnow", {
        method: "POST",
        headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30000),
      });
    } catch (error) {
      if (attempt === 2) throw error;
      await pause(2000 * (attempt + 1));
      continue;
    }
    if (response.status === 200 || response.status === 202) return response.status;
    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt === 2) throw new Error(`IndexNow returned HTTP ${response.status}.`);
    const retryAfter = response.headers.get("Retry-After");
    const delay = retryAfter && /^\d+$/.test(retryAfter)
      ? Number(retryAfter) * 1000
      : retryAfter ? Math.max(0, Date.parse(retryAfter) - Date.now()) : 2000 * (attempt + 1);
    if (!Number.isFinite(delay) || delay > 60000) throw new Error("IndexNow requested a longer retry delay; rerun the workflow later.");
    await pause(delay);
  }
}

async function submit() {
  const { host, key } = await config();
  const current = JSON.parse(await fs.readFile(currentPath, "utf8"));
  let previous;
  try {
    previous = JSON.parse(await fs.readFile(previousPath, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const urls = changedUrls(current, previous);
  // Its fingerprints are the next baseline, so a failed notification isn't retried;
  // the sitemap still carries those changes to crawlers.
  const keyLocation = `https://${host}/${key}.txt`;
  await waitUntilLive({ host, keyLocation, key, sitemapHash: current.sitemapHash });
  for (let offset = 0; offset < urls.length; offset += 10000) {
    const urlList = urls.slice(offset, offset + 10000);
    const status = await submitBatch({ host, key, keyLocation, urlList });
    console.log(`IndexNow received ${urlList.length} URLs (HTTP ${status}${status === 202 ? "; key validation pending" : ""}).`);
    urlList.forEach((url) => console.log(`  ${url}`));
  }
  console.log(previous
    ? `${urls.length} added, changed or removed URLs notified.`
    : "Initial baseline published. Future content changes will notify IndexNow; existing unchanged pages were not resubmitted.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const command = process.argv[2];
  const operation = command === "prepare" ? prepare : command === "submit" ? submit : undefined;
  if (!operation) {
    console.error("Usage: node scripts/indexnow.mjs prepare|submit");
    process.exitCode = 1;
  } else {
    operation().catch((error) => { console.error(error); process.exitCode = 1; });
  }
}
