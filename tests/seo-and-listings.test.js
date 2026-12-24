import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalUrl,
  categoryPageMetadata,
  listingPageMetadata,
} from '../src/seo.js';
import { getListingStatus, isListingVisible } from '../src/listingUtils.js';
import { decodePathSegment, getRouteSelection } from '../src/routing.js';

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
  assert.deepEqual(getRouteSelection('/location/%E0%A4%A'), {
    category: 'All',
    location: '',
  });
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

test('canonical URLs remove tracking parameters and fragments', () => {
  assert.equal(
    canonicalUrl('/listing/example?utm_source=campaign#details'),
    'https://kenmeal.com/listing/example'
  );
});
