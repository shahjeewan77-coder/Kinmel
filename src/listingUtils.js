const SOLD_LISTING_VISIBILITY_MS = 24 * 60 * 60 * 1000;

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

export function isHotSaleListing(item) {
  return Boolean(
    item?.is_hot_sale
    && item.is_approved
    && String(item.status || 'Active').toLowerCase() === 'active'
    && !String(item.category || '').toLowerCase().startsWith('rental:')
  );
}
