# olafdsouza.com

My personal site: work, writing, and a food section with reviews of places I've eaten. Every page is rendered to
HTML at build time and served from Cloudflare's edge.

**Stack:** [TanStack Start](https://tanstack.com/start) (React 19), [StyleX](https://stylexjs.com),
[Content Collections](https://www.content-collections.dev), and Cloudflare Workers and R2.

## Development

Needs Node 22 and pnpm.

```bash
pnpm install
pnpm dev        # http://localhost:3000
pnpm build      # prerenders every page into .cloudflare/output/
pnpm typecheck  # needs one build (or dev run) first, for the generated types
pnpm test
```

## Layout

| Path | What's there |
| --- | --- |
| `src/routes` | Pages, one file per route |
| `src/components/Info.ts` | Home page content: experience, education, links, books |
| `src/server.ts` | Worker entry: data for in-app navigation, 404s and the analytics proxy |
| `content/posts` | Blog posts (MDX) |
| `content/food` | Food ratings, notes and guides ([how it works](content/food/README.md)) |
| `scripts` | Food import, image resizing, sitemap and `llms.txt`, IndexNow |
| `docs` | Notes on [analytics](docs/analytics.md) and [IndexNow](docs/indexnow.md) |

## Common tasks

- **Write a post:** add `content/posts/<slug>.mdx` and put its cover in `public/covers`. Smaller copies are made on commit.
- **Import food ratings:** `pnpm food:import <export.zip> --upload`
- **Edit a food note:** `pnpm food:edit <slug>`

The pre-commit hook regenerates cover images, the sitemap, `robots.txt` and `llms.txt`.

## Deployment

Pushing to `main` builds, type-checks, tests and deploys the site, then tells search engines which pages changed.
