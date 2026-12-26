import { displayCategory } from './seo.js';

const SOLD_LISTING_VISIBILITY_MS = 24 * 60 * 60 * 1000;

export function getRecentListingsByCategory(listings, categories) {
  return categories.flatMap((category) => {
    const recentListings = listings
      .filter((item) => displayCategory(item.category) === category)
      .sort((a, b) => {
        const timestampA = Date.parse(a.created_at ?? '');
        const timestampB = Date.parse(b.created_at ?? '');
        return (Number.isFinite(timestampB) ? timestampB : 0)
          - (Number.isFinite(timestampA) ? timestampA : 0);
      })
      .slice(0, 5);

    return recentListings.length > 0
      ? [{ category, listings: recentListings }]
      : [];
  });
}

export function isListingVisible(item, { isPrivileged, now }) {
  if (!isPrivileged && !item.is_approved) return false;

  if (item.status === 'Sold' && item.sold_at) {
    const soldTime = new Date(item.sold_at).getTime();
    if ((now - soldTime) / SOLD_LISTING_VISIBILITY_MS > 1) return false;
  }

  return true;
}

export function getListingStatus(item) {
  const status = String(item.status || 'Active').toLowerCase();
  return {
    isSold: status === 'sold',
    isUnavailable: status !== 'active',
  };
}

export function getActiveListings(listings) {
  return listings.filter((item) => !getListingStatus(item).isUnavailable);
}

export function isHotSaleListing(item) {
  return Boolean(
    item?.is_hot_sale
    && item.is_approved
    && String(item.status || 'Active').toLowerCase() === 'active'
    && !String(item.category || '').toLowerCase().startsWith('rental:')
  );
}
