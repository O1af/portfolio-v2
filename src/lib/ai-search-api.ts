import { createServerFn } from "@tanstack/react-start";
import type { AiSearchResult } from "./ai-search";

export const searchWithAi = createServerFn({ method: "GET" })
  .validator((data: unknown) => {
    const query = (data as { query?: unknown })?.query;
    if (typeof query !== "string") throw new Error("query required");
    return { query: query.trim().slice(0, 200) };
  })
  .handler(async ({ data }): Promise<AiSearchResult[]> =>
    data.query.length < 3 ? [] : (await import("./ai-search")).searchSite(data.query)
  );
