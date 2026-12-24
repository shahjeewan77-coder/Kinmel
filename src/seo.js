export const SITE_URL = 'https://kenmeal.com';

export const HOME_PAGE_METADATA = {
  title: 'Kinmel Nepal | Buy & Sell in Dhangadhi, Kailali',
  description: 'Buy and sell in Dhangadhi, Kailali and Sudurpashchim, Nepal on Kinmel. Browse second-hand vehicles, real estate, electronics, jobs and local deals.',
};

export const HOME_PAGE_STRUCTURED_DATA = [
  {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': `${SITE_URL}/#organization`,
    name: 'Kinmel',
    url: `${SITE_URL}/`,
    logo: `${SITE_URL}/logo.png`,
    areaServed: [
      { '@type': 'City', name: 'Dhangadhi' },
      { '@type': 'AdministrativeArea', name: 'Kailali District' },
      { '@type': 'AdministrativeArea', name: 'Sudurpashchim Province' },
      { '@type': 'Country', name: 'Nepal' },
    ],
  },
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    name: 'Kinmel Nepal',
    url: `${SITE_URL}/`,
    inLanguage: 'en-NP',
    publisher: { '@id': `${SITE_URL}/#organization` },
  },
];

export const MARKETPLACE_CATEGORIES = [
  'Construction',
  'Vehicles',
  'Real Estate',
  'Mobile Phones',
  'Computers',
  'Electronics',
  'Home & Furniture',
  'Fashion',
  'Jobs',
];

export function slugify(value = '') {
  return String(value)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function categoryFromSlug(slug = '') {
  return MARKETPLACE_CATEGORIES.find((category) => slugify(category) === slug) || null;
}

export function displayCategory(category = '') {
  return String(category).replace(/^(Rental:|Buy\/Sell:)\s*/i, '').trim();
}

export function getListingImages(item) {
  if (!item?.image_url) return [];
  if (Array.isArray(item.image_url)) return item.image_url.filter((image) => typeof image === 'string');
  if (typeof item.image_url !== 'string') return [];

  try {
    const parsed = JSON.parse(item.image_url);
    if (Array.isArray(parsed)) return parsed.filter((image) => typeof image === 'string');
  } catch {
    return item.image_url.split(',').map((image) => image.trim()).filter(Boolean);
  }

  return [item.image_url];
}

export function listingCondition(item) {
  const copy = `${item?.title || ''} ${item?.description || ''}`.toLowerCase();
  if (/\b(refurbished|reconditioned)\b/.test(copy)) return 'https://schema.org/RefurbishedCondition';
  if (/\b(brand new|unused|new condition|new)\b/.test(copy)) return 'https://schema.org/NewCondition';
  return 'https://schema.org/UsedCondition';
}

export function categoryPageMetadata(category, city = '') {
  const place = city ? `${city}, Nepal` : 'Nepal';
  const normalizedCategory = displayCategory(category);
  const title = normalizedCategory === 'Vehicles'
    ? `Buy & Sell Used Motorcycles, Scooters & Vehicles in ${place} | Kinmel`
    : normalizedCategory === 'All'
      ? `Local Classifieds in ${place} | Kinmel`
      : `Buy & Sell ${normalizedCategory} in ${place} | Kinmel`;
  const description = normalizedCategory === 'Vehicles'
    ? `Browse used motorcycles, scooters, and other vehicles for sale in ${place}. Find local listings on Kinmel Nepal.`
    : normalizedCategory === 'All'
      ? `Browse local classifieds to buy, sell, and rent in ${place}. Find nearby listings on Kinmel Nepal.`
      : `Browse ${normalizedCategory.toLowerCase()} for sale in ${place}. Find local listings on Kinmel Nepal.`;

  return { title, description };
}

export function listingPageMetadata(item) {
  const city = item.city || 'Nepal';
  const price = Number(item.price);
  const priceText = Number.isFinite(price) ? `NPR ${price.toLocaleString('en-IN')}` : 'Price on request';
  const detailText = `${item.title || 'Classified listing'} ${item.description || ''}`;
  const yearInTitle = String(item.title || '').match(/\b(19|20)\d{2}\b/)?.[0];
  const year = yearInTitle ? null : detailText.match(/\b(19|20)\d{2}\b/)?.[0];
  const condition = listingCondition(item).endsWith('NewCondition')
    ? 'new'
    : listingCondition(item).endsWith('RefurbishedCondition')
      ? 'reconditioned'
      : 'used';
  const qualifiers = [year, condition].filter(Boolean).join(', ');
  const title = `${item.title || 'Classified listing'}${qualifiers ? ` (${qualifiers})` : ''} - ${priceText} in ${city}, Nepal | Kinmel`;
  const description = `${item.title || 'Classified listing'}${qualifiers ? ` (${qualifiers})` : ''} for sale in ${city}, Nepal for ${priceText}. ${item.description || 'Contact the seller on Kinmel Nepal for details.'}`
    .replace(/\s+/g, ' ')
    .slice(0, 300);
  const url = `${SITE_URL}/listing/${encodeURIComponent(item.id)}`;

  return { title, description, url };
}

export function canonicalUrl(pathname, origin = SITE_URL) {
  const canonical = new URL(pathname, origin);
  canonical.search = '';
  canonical.hash = '';
  canonical.pathname = canonical.pathname === '/' ? '/' : canonical.pathname.replace(/\/+$/, '');
  return canonical.toString();
}
