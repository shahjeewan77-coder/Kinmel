import { categoryFromSlug } from './seo.js';

export function decodePathSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return '';
  }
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
