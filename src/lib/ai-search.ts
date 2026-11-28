import { env } from "cloudflare:workers";
import { siteUrl } from "@/components/Info";

export type AiSearchResult = {
  path: string;
  title: string;
  preview: string;
  score: number;
};

const INSTANCE_PREFIX = "search-for-agents-";
const siteHost = new RegExp(`^(www\\.)?${new URL(siteUrl).host.replace(/\./g, "\\.")}`);

let instanceId: string | undefined;

async function findInstance(): Promise<string | undefined> {
  if (instanceId) return instanceId;
  const { result } = await env.AI_SEARCH.list({ search: INSTANCE_PREFIX });
  instanceId = result.find((instance) => instance.id.startsWith(INSTANCE_PREFIX))?.id;
  return instanceId;
}

function toPath(key: string): string {
  const path = key
    .replace(/^https?:\/\/[^/]+/, "")
    .replace(siteHost, "")
    .replace(/(^|\/)index(\.[^/]*)?\.md$/, "")
    .replace(/\.md$/, "")
    .replace(/\/+$/, "");
  return path.startsWith("/") ? path : `/${path}`;
}

function cleanLine(line: string): string {
  return line
    .replace(/^#+\s*/, "")
    .replace(/[*_`>]/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .trim();
}

function toResult(chunk: AiSearchSearchResponse["chunks"][number]): AiSearchResult {
  const path = toPath(chunk.item.key);
  const lines = chunk.text.split("\n").map(cleanLine).filter(Boolean);
  const heading = chunk.text.match(/^#\s+(.+)$/m)?.[1];
  const title = heading ? cleanLine(heading).split(" · ")[0].split(" | ")[0] : path;
  const preview = lines
    .filter((line) => !heading || line !== cleanLine(heading))
    .join(" ")
    .slice(0, 160);
  return { path, title, preview, score: chunk.score };
}

export async function searchSite(query: string): Promise<AiSearchResult[]> {
  try {
    const id = await findInstance();
    if (!id) return [];

    const { chunks } = await env.AI_SEARCH.get(id).search({
      query,
      ai_search_options: { retrieval: { max_num_results: 8 } },
    });

    const byPath = new Map<string, AiSearchResult>();
    for (const result of chunks.map(toResult)) {
      const existing = byPath.get(result.path);
      if (!existing || result.score > existing.score) byPath.set(result.path, result);
    }
    return [...byPath.values()].sort((a, b) => b.score - a.score).slice(0, 5);
  } catch {
    return [];
  }
}
