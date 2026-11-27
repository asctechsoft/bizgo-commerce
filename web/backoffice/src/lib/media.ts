/**
 * Image URL for the back-office. Seeded illustrations are static files of the storefront
 * (`/catalog-illustrative/...`); uploaded images are `/media/<hash>.<ext>` and are proxied by this app.
 */
export function mediaSrc(url: string): string {
  if (/^https?:\/\//.test(url) || url.startsWith('/media/')) return url;
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? '';
  return `${site.replace(/\/$/, '')}${url}`;
}
