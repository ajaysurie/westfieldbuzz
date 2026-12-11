/**
 * Public origin for every URL we publish (sitemap, canonical links, JSON-LD,
 * API `url` fields). Vercel serves www and redirects the apex to it, so
 * publishing the apex would cost crawlers and agents a redirect per fetch.
 */
export const SITE_ORIGIN = "https://www.westfieldbuzz.com";

/** The town the site is about; it leads lists of towns. */
export const HOME_TOWN = "Westfield";

/** Public contact address; Cloudflare Email Routing forwards it to Ajay. */
export const CONTACT_EMAIL = "hello@westfieldbuzz.com";
