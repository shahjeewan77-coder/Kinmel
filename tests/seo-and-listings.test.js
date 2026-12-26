import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  HOME_PAGE_METADATA,
  HOME_PAGE_STRUCTURED_DATA,
  canonicalUrl,
  categoryPageMetadata,
  listingPageMetadata,
} from '../src/seo.js';
import {
  getActiveListings,
  getListingStatus,
  getRecentListingsByCategory,
  isHotSaleListing,
  isListingVisible,
} from '../src/listingUtils.js';
import {
  decodePathSegment,
  getListingIdFromPath,
  getRouteSelection,
  listingPath,
} from '../src/routing.js';

test('category and location paths resolve into marketplace selections', () => {
  assert.deepEqual(getRouteSelection('/category/vehicles'), {
    category: 'Vehicles',
    location: '',
  });
  assert.deepEqual(getRouteSelection('/location/dhangadhi'), {
    category: 'All',
    location: 'dhangadhi',
  });
  assert.deepEqual(getRouteSelection('/category/not-a-category'), {
    category: 'All',
    location: '',
  });
});

test('malformed encoded paths do not throw while decoding', () => {
  assert.equal(decodePathSegment('%E0%A4%A'), '');
  assert.equal(getListingIdFromPath('/listing/%E0%A4%A'), null);
  assert.deepEqual(getRouteSelection('/location/%E0%A4%A'), {
    category: 'All',
    location: '',
  });
});

test('listing routes round-trip IDs safely', () => {
  assert.equal(listingPath('listing/one'), '/listing/listing%2Fone');
  assert.equal(getListingIdFromPath('/listing/listing%2Fone'), 'listing/one');
  assert.equal(getListingIdFromPath('/category/vehicles'), null);
});

test('public listing visibility hides pending listings except for privileged users', () => {
  const pending = { is_approved: false, status: 'Active' };
  assert.equal(isListingVisible(pending, { isPrivileged: false, now: 1 }), false);
  assert.equal(isListingVisible(pending, { isPrivileged: true, now: 1 }), true);
});

test('sold listings remain visible for 24 hours and are hidden afterward', () => {
  const now = Date.parse('2026-12-24T00:00:00Z');
  const sold = {
    is_approved: true,
    status: 'Sold',
    sold_at: new Date(now - 24 * 60 * 60 * 1000).toISOString(),
  };
  assert.equal(isListingVisible(sold, { isPrivileged: false, now }), true);
  sold.sold_at = new Date(now - 24 * 60 * 60 * 1000 - 1).toISOString();
  assert.equal(isListingVisible(sold, { isPrivileged: false, now }), false);
});

test('listing status distinguishes sold from other unavailable states', () => {
  assert.deepEqual(getListingStatus({ status: 'Sold' }), {
    isSold: true,
    isUnavailable: true,
  });
  assert.deepEqual(getListingStatus({ status: 'Expired' }), {
    isSold: false,
    isUnavailable: true,
  });
  assert.deepEqual(getListingStatus({ status: 'Active' }), {
    isSold: false,
    isUnavailable: false,
  });
});

test('featured listings skip sold and unavailable ads so active ads can take their place', () => {
  const activeListings = getActiveListings([
    { id: 'sold', status: 'Sold' },
    { id: 'next', status: 'Active' },
    { id: 'expired', status: 'Expired' },
    { id: 'legacy' },
  ]);

  assert.deepEqual(activeListings.map(({ id }) => id), ['next', 'legacy']);
});

test('only approved active buy-and-sell ads qualify for Hot Sales', () => {
  const activeHotSale = {
    is_hot_sale: true,
    is_approved: true,
    status: 'Active',
    category: 'Buy/Sell: Vehicles',
  };
  assert.equal(isHotSaleListing(activeHotSale), true);
  assert.equal(isHotSaleListing({ ...activeHotSale, status: 'Sold' }), false);
  assert.equal(isHotSaleListing({ ...activeHotSale, is_approved: false }), false);
  assert.equal(isHotSaleListing({ ...activeHotSale, category: 'Rental: Real Estate' }), false);
  assert.equal(isHotSaleListing({ ...activeHotSale, is_hot_sale: false }), false);
});

test('category showcases contain at most five newest listings and omit empty categories', () => {
  const listings = Array.from({ length: 6 }, (_, index) => ({
    id: `vehicle-${index}`,
    category: 'Buy/Sell: Vehicles',
    created_at: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
  }));
  listings.push({
    id: 'home-1',
    category: 'Buy/Sell: Real Estate',
    created_at: '2026-01-02T00:00:00Z',
  });

  const showcases = getRecentListingsByCategory(listings, ['Vehicles', 'Real Estate', 'Jobs']);

  assert.deepEqual(showcases.map(({ category }) => category), ['Vehicles', 'Real Estate']);
  assert.deepEqual(
    showcases[0].listings.map(({ id }) => id),
    ['vehicle-5', 'vehicle-4', 'vehicle-3', 'vehicle-2', 'vehicle-1']
  );
});

test('vehicle and listing metadata include location, year, condition, and NPR', () => {
  assert.match(categoryPageMetadata('Vehicles', 'Dhangadhi').title, /Used Motorcycles.*Dhangadhi/);
  const metadata = listingPageMetadata({
    id: 'listing-1',
    title: 'Honda Dio',
    description: '2018 model, used condition',
    price: 185000,
    city: 'Dhangadhi',
  });
  assert.match(metadata.title, /Honda Dio \(2018, used\)/);
  assert.match(metadata.title, /NPR 1,85,000/);
  assert.match(metadata.title, /Dhangadhi, Nepal/);
});

test('homepage advertises local marketplace metadata and organization/site schemas', async () => {
  assert.match(HOME_PAGE_METADATA.title, /Kinmel.*Buy & Sell.*Dhangadhi.*Kailali/);
  assert.match(HOME_PAGE_METADATA.description, /Sudurpashchim, Nepal/);
  assert.match(HOME_PAGE_METADATA.description, /vehicles, real estate, electronics, jobs/);
  assert.deepEqual(HOME_PAGE_STRUCTURED_DATA.map((schema) => schema['@type']), [
    'Organization',
    'WebSite',
  ]);

  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<h1>Buy &amp; Sell in Dhangadhi, Kailali &amp; Nepal<\/h1>/);
  assert.match(html, /<meta name="robots" content="index, follow"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/kenmeal\.com\/"/);
  const jsonLdMatch = html.match(/<script id="kinmel-jsonld" type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(jsonLdMatch);
  const homepageSchemas = JSON.parse(jsonLdMatch[1]);
  assert.deepEqual(homepageSchemas.map((schema) => schema['@type']), ['Organization', 'WebSite']);
});

test('canonical URLs remove tracking parameters and fragments', () => {
  assert.equal(
    canonicalUrl('/listing/example?utm_source=campaign#details'),
    'https://kenmeal.com/listing/example'
  );
});
