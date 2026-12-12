export const SITE_HOST = "olafdsouza.com";
export const WEBSITE_ID = "678d097c-e83c-4f9f-940d-e47bbd679f5e";
export const ACTIONS = [
  "engaged",
  "directions_click",
  "restaurant_website_click",
  "photo_open",
  "guide_to_place",
  "article_read",
  "github_click",
  "linkedin_click",
  "email_click",
] as const;
export type Action = (typeof ACTIONS)[number];
