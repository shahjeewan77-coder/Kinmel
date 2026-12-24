import { categoryFromSlug } from './seo.js';

export const PENDING_LISTING_LOGIN_KEY = 'kinmel_pending_listing_login';

export function decodePathSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
}

export function getListingIdFromPath(pathname) {
  const match = pathname.match(/^\/listing\/([^/]+)\/?$/);
  if (!match) return null;

  return decodePathSegment(match[1]) || null;
}

export function listingPath(id) {
  return `/listing/${encodeURIComponent(String(id))}`;
}

export function getRouteSelection(pathname) {
  const categoryMatch = pathname.match(/^\/category\/([^/]+)\/?$/);
  if (categoryMatch) {
    const category = categoryFromSlug(decodePathSegment(categoryMatch[1]));
    return { category: category || 'All', location: '' };
  }

  const locationMatch = pathname.match(/^\/location\/([^/]+)\/?$/);
  if (locationMatch) {
    return { category: 'All', location: decodePathSegment(locationMatch[1]) };
  }

  return { category: 'All', location: '' };
}
