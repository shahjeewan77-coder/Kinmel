import {
  displayCategory,
  MARKETPLACE_CATEGORIES,
  slugify,
  SITE_URL,
} from '../src/seo.js';
import { createPublicSupabaseClient, getActiveListings } from '../lib/seoData.js';

function escapeXml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).send('Method not allowed');
    return;
  }

  try {
    const listings = await getActiveListings(createPublicSupabaseClient());
    const pagePaths = new Set(['/']);
    MARKETPLACE_CATEGORIES.forEach((category) => {
      pagePaths.add(`/category/${slugify(category)}`);
    });

    listings.forEach((listing) => {
      const category = displayCategory(listing.category);
      const categorySlug = slugify(category);
      const citySlug = slugify(listing.city || '');

      pagePaths.add(`/listing/${encodeURIComponent(listing.id)}`);
      if (categorySlug) pagePaths.add(`/category/${categorySlug}`);
      if (citySlug) pagePaths.add(`/location/${citySlug}`);
    });

    const listingDates = new Map(
      listings.map((listing) => [
        `/listing/${encodeURIComponent(listing.id)}`,
        listing.created_at,
      ])
    );
    const urlsXml = [...pagePaths]
      .map((path) => {
        const lastModRaw = listingDates.get(path);
        const lastMod = lastModRaw && Number.isFinite(new Date(lastModRaw).getTime())
          ? `\n    <lastmod>${new Date(lastModRaw).toISOString()}</lastmod>`
          : '';
        return `  <url>
    <loc>${escapeXml(`${SITE_URL}${path}`)}</loc>${lastMod}
    <changefreq>${path.startsWith('/listing/') ? 'daily' : 'weekly'}</changefreq>
    <priority>${path === '/' ? '1.0' : path.startsWith('/listing/') ? '0.8' : '0.7'}</priority>
  </url>`;
      })
      .join('\n');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urlsXml}
</urlset>`;

    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.status(200).send(req.method === 'HEAD' ? '' : xml);
  } catch (error) {
    console.error('Error generating sitemap:', error.message);
    res.status(500).send('Error generating sitemap');
  }
}
