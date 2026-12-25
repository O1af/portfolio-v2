# Portfolio analytics

The prerendered head queues one pageview immediately on the two production hosts.
The router adds a view on a new pathname, including history navigation. Query and
fragment changes alone do not add views. Loading and sending never block links.

Use Cmd/Ctrl+K, search for **analytics**, and select **Disable analytics in this browser**.
The preference lives in local storage on this origin. Repeat to re-enable it.
This affects future visits. Earlier pageviews remain in Umami.

## Reading the events

- `engaged` fires on the first click or tap, page navigation, half-screen scroll
  (minimum 120 pixels), or 15 seconds of visible time. A rolling 30-minute
  window per tab approximates a visit. It can differ from Umami sessions.
- `article_read` fires once per article view after 30 visible seconds and reaching
  75% of the article. This estimates reading depth.
- `guide_to_place` counts a restaurant link followed from a guide.
- `directions_click`, `restaurant_website_click` and `photo_open` measure actions
  on restaurant pages. Group by page to compare restaurants.
- `github_click`, `linkedin_click` and `email_click` include the command palette.

Use Search Console for search clicks and Umami for what happens after arrival.
Compare equivalent time windows after rollout. Earlier tracker timing and
filters mean old totals are not directly comparable.

## Collection and checks

On December 15, 2026, the collector started checking Cloudflare's verified
category and explicit crawler product names in addition to the verified-bot
flag. Earlier reports include crawler traffic. The checks apply only to
analytics POSTs to `/d`. Crawlers can still read and index the site.

On December 25, 2026, the data-centre filter returned after being off since
December 12. Without it, over half of sessions looked automated. It drops hits
from cloud and hosting networks, so some people on a VPN are not counted.
iCloud Private Relay and WARP are still counted. Totals from December 12 to 25
include these bots.

The log reasons are `verified_bot`, `verified_category`, `crawler_product` and
`data_centre`. Each filtered request contributes once. A low bot score, browser,
screen size, missing referrer or lack of engagement never excludes a visit
by itself. Some automation can still resemble human traffic. No session replay.
The Worker accepts the production site ID and approved event fields, strips
client-supplied identity overrides, and forwards Cloudflare location and IP
over HTTPS to the self-hosted collector.

In Cloudflare Workers Logs, filter on component `portfolio-analytics`, count
entries by `outcome`, then group by `reason`. Accepted events use their event
name or `pageview`. Check `failed` for upstream status codes, `invalid` for
bad payloads and `filtered` for excluded traffic. These are request counts.
The custom log fields omit visitors, URLs and credentials.

The Worker holds a random 256-bit hex credential in `UMAMI_PROXY_SECRET`.
The Umami fork checks its SHA-256 digest server-side. Keep the existing
`TRUST_CLIENT_HEADERS` setting enabled on that instance. Never expose the
credential through public environment variables, logs or the tracker.
When rotating it, deploy a second accepted digest to Umami first, replace the
Worker secret, check the connection, then retire the old digest.
`curl -I https://olafdsouza.com/d` must return 204. A direct HEAD to the
collector without the credential returns 403. Neither check records a visit.
