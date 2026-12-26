import assert from 'node:assert/strict';
import test from 'node:test';
import {
  listingVisibleToActor,
  normalizeListingFields,
} from '../server/localPostgresPlugin.js';

test('new local listings ignore client-supplied ownership and approval fields', () => {
  const fields = normalizeListingFields({
    title: '  Desk  ',
    category: 'Furniture',
    price: '2500',
    image_url: ['https://example.com/desk.jpg'],
    user_id: 'forged-user-id',
    user_email: 'forged@example.com',
    is_approved: false,
  }, { creating: true, role: 'user' });

  assert.deepEqual(fields, {
    title: 'Desk',
    category: 'Furniture',
    price: 2500,
    image_url: '["https://example.com/desk.jpg"]',
  });
});

test('local listing inputs reject invalid prices and unauthorized moderation fields', () => {
  assert.throws(
    () => normalizeListingFields({
      title: 'Desk',
      category: 'Furniture',
      price: '-1',
    }, { creating: true, role: 'user' }),
    { status: 400 }
  );

  assert.throws(
    () => normalizeListingFields({ is_approved: true }, { creating: false, role: 'user' }),
    { status: 403 }
  );

  assert.throws(
    () => normalizeListingFields({ is_hot_sale: true }, { creating: false, role: 'editor' }),
    { status: 403 }
  );
});

test('local listing reads respect approval and sold-listing visibility', () => {
  const publicActor = { user: null, role: 'user' };
  const ownerActor = { user: { id: 'listing-owner' }, role: 'user' };
  const editorActor = { user: { id: 'editor' }, role: 'editor' };

  assert.equal(listingVisibleToActor({ is_approved: true, status: 'Active' }, publicActor), true);
  assert.equal(listingVisibleToActor({ is_approved: false, status: 'Active' }, publicActor), false);
  assert.equal(listingVisibleToActor({
    user_id: 'listing-owner',
    is_approved: false,
    status: 'Active',
  }, ownerActor), true);
  assert.equal(listingVisibleToActor({
    is_approved: true,
    status: 'Sold',
    sold_at: new Date(Date.now() - 25 * 60 * 60 * 1000),
  }, publicActor), false);
  assert.equal(listingVisibleToActor({
    is_approved: false,
    status: 'Active',
  }, editorActor), true);
});
