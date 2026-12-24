import {
  categoryFromSlug,
  categoryPageMetadata,
  displayCategory,
  getListingImages,
  listingCondition,
  listingPageMetadata,
  slugify,
  SITE_URL,
} from '../src/seo.js';
import {
  createPublicSupabaseClient,
  getActiveListings,
  getPublicListing,
} from '../lib/seoData.js';

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function jsonForHtml(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

function pageHtml({ title, description, canonical, body, structuredData, image, type = 'website', robots = 'index,follow' }) {
  const imageTag = image ? `<meta property="og:image" content="${escapeHtml(image)}">` : '';
  const jsonLd = structuredData
    ? `<script type="application/ld+json">${jsonForHtml(structuredData)}</script>`
    : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}">
    <meta name="robots" content="${robots}">
    <link rel="canonical" href="${escapeHtml(canonical)}">
    <meta property="og:type" content="${escapeHtml(type)}">
    <meta property="og:title" content="${escapeHtml(title)}">
    <meta property="og:description" content="${escapeHtml(description)}">
    <meta property="og:url" content="${escapeHtml(canonical)}">
    ${imageTag}
    ${jsonLd}
  </head>
  <body>
    <header><a href="/">Kinmel Nepal</a></header>
    <main>${body}</main>
  </body>
</html>`;
}

function listingCard(listing) {
  const href = `/listing/${encodeURIComponent(listing.id)}`;
  const image = getListingImages(listing)[0];
  return `<article>
    <a href="${href}">${image ? `<img src="${escapeHtml(image)}" alt="${escapeHtml(listing.title)}" width="240">` : ''}
      <h2>${escapeHtml(listing.title)}</h2>
    </a>
    <p>NPR ${escapeHtml(Number(listing.price).toLocaleString('en-IN'))} · ${escapeHtml(listing.city || 'Nepal')}</p>
  </article>`;
}

function categoryNavigation() {
  const categories = [
    'Vehicles',
    'Real Estate',
    'Mobile Phones',
    'Electronics',
    'Construction',
    'Home & Furniture',
  ];
  return `<nav aria-label="Marketplace categories">${categories.map((category) =>
    `<a href="/category/${slugify(category)}">${escapeHtml(category)}</a>`
  ).join(' · ')}</nav>`;
}

function unavailableListingHtml(title, description, canonical, listings) {
  const recommendations = listings.length
    ? `<h2>Active listings you may like</h2>${listings.map(listingCard).join('')}`
    : '<p>Browse categories to find other active listings.</p>';
  return pageHtml({
    title,
    description,
    canonical,
    robots: 'noindex, nofollow',
    body: `<h1>${escapeHtml(title.replace(' | Kinmel', ''))}</h1>
      <p>${escapeHtml(description)}</p>
      <section aria-label="Similar active listings">${recommendations}</section>
      ${categoryNavigation()}`,
  });
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.status(405).send('Method not allowed');
    return;
  }

  try {
    const supabase = createPublicSupabaseClient();
    const type = String(req.query.type || '');

    if (type === 'listing') {
      const id = String(req.query.id || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
        const activeListings = await getActiveListings(supabase);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.status(404).send(req.method === 'HEAD' ? '' : unavailableListingHtml(
          'Listing not found | Kinmel',
          'This listing does not exist or is no longer public.',
          `${SITE_URL}/`,
          activeListings.slice(0, 8)
        ));
        return;
      }
      const listing = id ? await getPublicListing(supabase, id) : null;
      if (!listing) {
        const activeListings = await getActiveListings(supabase);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.status(404).send(req.method === 'HEAD' ? '' : unavailableListingHtml(
          'Listing unavailable | Kinmel',
          'This listing was removed or is awaiting approval. Browse active listings instead.',
          `${SITE_URL}/listing/${encodeURIComponent(id)}`,
          activeListings.slice(0, 8)
        ));
        return;
      }

      if (String(listing.status || '').toLowerCase() !== 'active') {
        const similarListings = (await getActiveListings(supabase))
          .filter((candidate) => displayCategory(candidate.category) === displayCategory(listing.category))
          .slice(0, 8);
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.status(410).send(req.method === 'HEAD' ? '' : unavailableListingHtml(
          'This listing has been sold | Kinmel',
          'This listing is no longer available. Browse similar active listings below.',
          `${SITE_URL}/listing/${encodeURIComponent(id)}`,
          similarListings
        ));
        return;
      }

      const metadata = listingPageMetadata(listing);
      const images = getListingImages(listing);
      const price = Number(listing.price);
      const product = {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: listing.title,
        description: listing.description || `${listing.title} for sale in ${listing.city || 'Nepal'}.`,
        image: images,
        offers: {
          '@type': 'Offer',
          url: metadata.url,
          price: Number.isFinite(price) ? price : undefined,
          priceCurrency: 'NPR',
          itemCondition: listingCondition(listing),
          availability: 'https://schema.org/InStock',
        },
      };
      const body = `<article>
        <p>${escapeHtml(displayCategory(listing.category))} · ${escapeHtml(listing.city || 'Nepal')}, Nepal</p>
        <h1>${escapeHtml(listing.title)}</h1>
        <p><strong>NPR ${escapeHtml(Number.isFinite(price) ? price.toLocaleString('en-IN') : 'Price on request')}</strong></p>
        ${images.map((image) => `<img src="${escapeHtml(image)}" alt="${escapeHtml(listing.title)}" width="720">`).join('')}
        <p>${escapeHtml(listing.description || 'Contact the seller for details.')}</p>
        <h2>More active listings</h2>
        <div>${categoryNavigation()}</div>
      </article>`;

      const similarListings = (await getActiveListings(supabase))
        .filter((candidate) => candidate.id !== listing.id
          && displayCategory(candidate.category) === displayCategory(listing.category))
        .slice(0, 8);
      const similarHtml = similarListings.length
        ? similarListings.map(listingCard).join('')
        : '<p>Browse other categories to find active listings.</p>';
      const html = pageHtml({
        ...metadata,
        canonical: metadata.url,
        body: `${body}<section aria-label="Similar active listings">${similarHtml}</section>`,
        structuredData: product,
        image: images[0],
        type: 'product',
      });

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
      res.status(200).send(req.method === 'HEAD' ? '' : html);
      return;
    }

    const listings = await getActiveListings(supabase);
    let path;
    let title;
    let description;
    let pageListings;

    if (type === 'category') {
      const slug = String(req.query.slug || '');
      const category = categoryFromSlug(slug);
      if (!category) {
        res.status(404).send('Category not found');
        return;
      }
      path = `/category/${slugify(category)}`;
      ({ title, description } = categoryPageMetadata(category));
      pageListings = listings.filter((listing) => !String(listing.category || '').startsWith('Rental:')
        && displayCategory(listing.category) === category);
    } else if (type === 'location') {
      const slug = String(req.query.slug || '');
      const city = [...new Set(listings.map((listing) => listing.city).filter(Boolean))]
        .find((candidate) => slugify(candidate) === slug);
      if (!city) {
        res.status(404).send('Location not found');
        return;
      }
      path = `/location/${slugify(city)}`;
      ({ title, description } = categoryPageMetadata('All', city));
      pageListings = listings.filter((listing) => listing.city === city);
    } else {
      res.status(404).send('SEO page not found');
      return;
    }

    const canonical = `${SITE_URL}${path}`;
    const collection = {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      url: canonical,
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: pageListings.map((listing, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          url: `${SITE_URL}/listing/${encodeURIComponent(listing.id)}`,
          name: listing.title,
        })),
      },
    };
    const cards = pageListings.map(listingCard).join('') || '<p>No active listings are available yet.</p>';
    const body = `<h1>${escapeHtml(title.replace(' | Kinmel', ''))}</h1>
      <p>${escapeHtml(description)}</p>
      ${categoryNavigation()}
      <section aria-label="Active listings">${cards}</section>`;

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
    res.status(200).send(req.method === 'HEAD' ? '' : pageHtml({
      title,
      description,
      canonical,
      body,
      structuredData: collection,
    }));
  } catch (error) {
    console.error('Error rendering SEO page:', error.message);
    res.status(500).send('Error rendering SEO page');
  }
}
