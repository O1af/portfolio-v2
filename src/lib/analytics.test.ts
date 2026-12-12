// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://olafdsouza.com/"}
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { analyticsInitScript, clickAction } from "./analytics";

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  history.replaceState(null, "", "/");
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.head.querySelector('script[src="/x.js"]')?.remove();
  document.body.replaceChildren();
  localStorage.clear();
  sessionStorage.clear();
  delete window.portfolioTrack;
});

it("queues the first view immediately and deduplicates hydration and same-path renders", async () => {
  const { observePage } = await import("./analytics");
  window.eval(analyticsInitScript);
  window.eval(analyticsInitScript);
  const scripts = document.querySelectorAll<HTMLScriptElement>('script[src="/x.js"]');
  expect(scripts).toHaveLength(1);
  expect(scripts[0].dataset.autoTrack).toBe("false");
  observePage("/")?.();
  observePage("/")?.();
  history.pushState(null, "", "/food");
  observePage("/food")?.();
  const events: unknown[] = [];
  vi.stubGlobal("umami", { track: async (create: (data: object) => unknown) => events.push(create({})) });
  scripts[0].dispatchEvent(new Event("load"));
  expect(events).toEqual([
    expect.objectContaining({ url: location.origin + "/", name: undefined }),
    expect.objectContaining({ url: location.href, referrer: "/", name: undefined }),
    expect.objectContaining({ name: "engaged" }),
  ]);
});

it("skips loading entirely for opted-out browsers", () => {
  localStorage.setItem("umami.disabled", "1");
  window.eval(analyticsInitScript);
  expect(window.portfolioTrack).toBeUndefined();
  expect(document.querySelector('script[src="/x.js"]')).toBeNull();
});

it("uses visible time and article depth, then cleans up", async () => {
  const { observePage } = await import("./analytics");
  const track = window.portfolioTrack = vi.fn();
  document.body.innerHTML = '<article><div class="prose"></div></article>';
  const rect = vi.spyOn(document.querySelector(".prose")!, "getBoundingClientRect");
  rect.mockReturnValue(new DOMRect(0, 0, 500, 3000));
  const stop = observePage("/blog/test");
  vi.advanceTimersByTime(10_000);
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(90_000);
  expect(track).not.toHaveBeenCalled();
  hidden.mockReturnValue(false);
  document.dispatchEvent(new Event("visibilitychange"));
  vi.advanceTimersByTime(5000);
  expect(track.mock.calls).toEqual([["engaged"]]);
  vi.advanceTimersByTime(16_000);
  expect(track).toHaveBeenCalledOnce();
  rect.mockReturnValue(new DOMRect(0, -2000, 500, 3000));
  window.dispatchEvent(new Event("scroll"));
  window.dispatchEvent(new Event("scroll"));
  expect(track.mock.calls).toEqual([["engaged"], ["article_read"]]);
  stop?.();
  expect(vi.getTimerCount()).toBe(0);
});

it("counts a meaningful scroll once per visit, even across page mounts", async () => {
  const { observePage } = await import("./analytics");
  const track = window.portfolioTrack = vi.fn();
  const stop = observePage("/");
  vi.stubGlobal("scrollY", 800);
  window.dispatchEvent(new Event("scroll"));
  expect(track.mock.calls).toEqual([["engaged"]]);
  stop?.();
  const clean = observePage("/");
  vi.advanceTimersByTime(16_000);
  expect(track).toHaveBeenCalledOnce();
  clean?.();
});

it("recognizes restaurant, guide and portfolio actions from nested elements", () => {
  history.replaceState(null, "", "/food/nyc/thai");
  for (const [attribute, action] of [
    ['href="/food/place/test"', "guide_to_place"],
    ['href="https://github.com/O1af"', "github_click"],
    ['href="https://www.linkedin.com/in/example"', "linkedin_click"],
    ['href="mailto:example@example.com"', "email_click"],
    ['data-analytics="directions_click"', "directions_click"],
    ['data-analytics="restaurant_website_click"', "restaurant_website_click"],
    ['data-analytics="photo_open"', "photo_open"],
  ]) {
    document.body.innerHTML = '<a ' + attribute + '><span></span></a>';
    expect(clickAction(document.querySelector("span")!)).toBe(action);
  }
});
