import { SITE_HOST, WEBSITE_ID, type Action } from "./analytics-config";

declare global {
  interface Window {
    portfolioTrack?: (name?: Action) => void;
  }
}

// Runs in the prerendered head. Capture the landing URL before hydration, load
// asynchronously, and let the router own pageviews (including back/forward).
export const analyticsInitScript = `(() => {
  const domains = ["${SITE_HOST}", "www.${SITE_HOST}"];
  if (location.protocol !== "https:" || !domains.includes(location.host) || window.portfolioTrack) return;
  try { if (localStorage.getItem("umami.disabled")) return; } catch {}
  const script = document.createElement("script");
  script.async = true;
  script.src = "/x.js";
  script.dataset.websiteId = "${WEBSITE_ID}";
  script.dataset.domains = domains.join(",");
  script.dataset.autoTrack = "false";
  let previous = document.referrer;
  let current;
  let queue = [];
  window.portfolioTrack = name => {
    const url = location.href;
    if (!name) {
      if (current) previous = current;
      current = url;
    }
    const referrer = previous.startsWith(location.origin + "/") ? previous.slice(location.origin.length) : previous;
    const fields = { name, url, title: document.title, referrer };
    const send = () => {
      try { window.umami.track(payload => ({ ...payload, ...fields })).catch(() => {}); } catch {}
    };
    if (window.umami) send();
    else if (queue.length < 32) queue.push(send);
  };
  script.onload = () => { for (const send of queue) send(); queue = []; };
  script.onerror = () => { queue = []; delete window.portfolioTrack; };
  window.portfolioTrack();
  document.head.appendChild(script);
})();`;

export function analyticsDisabled() {
  try {
    return !!localStorage.getItem("umami.disabled");
  } catch {
    return false;
  }
}

export function toggleAnalytics() {
  try {
    if (analyticsDisabled()) localStorage.removeItem("umami.disabled");
    else localStorage.setItem("umami.disabled", "1");
    location.reload();
  } catch {
    // If storage is unavailable, still honor an opt-out for this document.
    delete window.portfolioTrack;
  }
}

export function track(name: Action) {
  if (!analyticsDisabled()) window.portfolioTrack?.(name);
}

export function clickAction(target: Element): Action | undefined {
  const marked = target.closest("[data-analytics]")?.getAttribute("data-analytics");
  if (marked === "directions_click" || marked === "restaurant_website_click" || marked === "photo_open") {
    return marked;
  }
  const link = target.closest("a");
  if (!link) return;
  if (link.protocol === "mailto:") return "email_click";
  if (link.hostname === "github.com") return "github_click";
  if (["linkedin.com", "www.linkedin.com"].includes(link.hostname)) return "linkedin_click";
  if (link.origin === location.origin && link.pathname.startsWith("/food/place/") &&
      /^\/food\/(?!place\/)[^/]+\/[^/]+\/?$/.test(location.pathname)) return "guide_to_place";
}

const VISIT_WINDOW = 30 * 60_000;
let lastEngagement = 0;
let lastPath: string | undefined;

// A rolling, per-tab approximation of a visit. No persistent visitor ID.
function engage() {
  const now = Date.now();
  if (!lastEngagement) {
    try { lastEngagement = Number(sessionStorage.getItem("portfolio.engaged")); } catch {}
  }
  const first = !lastEngagement || now - lastEngagement >= VISIT_WINDOW;
  if (!first && now - lastEngagement < 1000) return;
  lastEngagement = now;
  try { sessionStorage.setItem("portfolio.engaged", String(now)); } catch {}
  if (first) track("engaged");
}

/** Attach once per pathname. Never cancel or wait for a link, tap, or navigation. */
export function observePage(path: string) {
  if (!window.portfolioTrack || analyticsDisabled()) return;
  if (lastPath && lastPath !== path) {
    window.portfolioTrack();
    engage();
  }
  lastPath = path;
  const startY = window.scrollY;
  const article = /^\/blog\/[^/]+\/?$/.test(path);
  let timeReached = false;
  let read = false;
  let timeEngaged = false;
  let scrolled = false;
  let elapsed = 0;
  let visibleSince = 0;
  let engagementTimer: number;
  let readingTimer: number;

  function checkRead() {
    if (!timeReached || read || document.hidden) return;
    const body = document.querySelector("article .prose")?.getBoundingClientRect();
    if (body && body.height > 0 && innerHeight >= body.top + body.height * 0.75) {
      read = true;
      track("article_read");
    }
  }

  function pause() {
    window.clearTimeout(engagementTimer);
    window.clearTimeout(readingTimer);
    elapsed += performance.now() - visibleSince;
  }
  function resume() {
    visibleSince = performance.now();
    if (!timeEngaged) {
      engagementTimer = window.setTimeout(() => {
        if (document.hidden) return;
        timeEngaged = true;
        engage();
      }, Math.max(0, 15_000 - elapsed));
    }
    if (article && !read) {
      readingTimer = window.setTimeout(() => {
        timeReached = true;
        checkRead();
      }, Math.max(0, 30_000 - elapsed));
    }
  }
  function visibility() {
    if (document.hidden) pause();
    else resume();
  }
  function onClick(event: MouseEvent) {
    if (!(event.target instanceof Element)) return;
    const action = clickAction(event.target);
    // The guide's keyboard shortcut activates a row with link.click().
    if (event.isTrusted || action === "guide_to_place") {
      engage();
      if (action) track(action);
    }
  }
  function onScroll() {
    if (document.hidden) return;
    if (!scrolled && Math.abs(scrollY - startY) >= Math.max(120, innerHeight / 2)) {
      scrolled = true;
      engage();
    }
    checkRead();
  }

  if (!document.hidden) resume();
  document.addEventListener("visibilitychange", visibility);
  document.addEventListener("click", onClick, true);
  window.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    pause();
    document.removeEventListener("visibilitychange", visibility);
    document.removeEventListener("click", onClick, true);
    window.removeEventListener("scroll", onScroll);
  };
}
