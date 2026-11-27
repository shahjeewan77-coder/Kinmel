import { createClient } from '@supabase/supabase-js';

const SITE_URL = 'https://www.kenmeal.com';

function escapeXml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export default async function handler(req, res) {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    res.status(500).send('Missing Supabase environment variables');
    return;
  }

  const supabase = createClient(supabaseUrl, supabaseKey);

  // Fetch approved, non-sold (or active) listings
  const { data: listings, error } = await supabase
    .from('listings')
    .select('id, updated_at, created_at, status, is_approved')
    .eq('is_approved', true)
    .neq('status', 'Sold')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Sitemap query error:', error.message);
    res.status(500).send('Error generating sitemap');
    return;
  }

  const staticPages = [
    { path: '/', changefreq: 'daily', priority: '1.0' }
  ];

  const staticUrlsXml = staticPages
    .map(
      (page) => `  <url>
    <loc>${escapeXml(`${SITE_URL}${page.path}`)}</loc>
    <changefreq>${page.changefreq}</changefreq>
    <priority>${page.priority}</priority>
  </url>`
    )
    .join('\n');

  const listingUrlsXml = (listings || [])
    .map((item) => {
      const lastModRaw = item.updated_at || item.created_at;
      const lastModTag = lastModRaw
        ? `\n    <lastmod>${escapeXml(new Date(lastModRaw).toISOString())}</lastmod>`
        : '';

      return `  <url>
    <loc>${escapeXml(`${SITE_URL}/listing/${encodeURIComponent(item.id)}`)}</loc>${lastModTag}
    <changefreq>daily</changefreq>
    <priority>0.8</priority>
  </url>`;
    })
    .join('\n');

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${staticUrlsXml}
${listingUrlsXml ? `\n${listingUrlsXml}` : ''}
</urlset>`;

  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  // Cache for 5 minutes on Vercel's edge, serving stale briefly while revalidating
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  res.status(200).send(xml);
}
