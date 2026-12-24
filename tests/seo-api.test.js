import test from 'node:test';
import assert from 'node:assert/strict';
import seoHandler from '../api/seo.js';
import sitemapHandler from '../api/sitemap.xml.js';

const activeId = '11111111-1111-4111-8111-111111111111';
const soldId = '22222222-2222-4222-8222-222222222222';
const missingId = '33333333-3333-4333-8333-333333333333';
const activeListing = {
  id: activeId,
  title: 'Honda Dio 2020',
  description: 'Used scooter in Dhangadhi',
  price: 185000,
  category: 'Buy/Sell: Vehicles',
  image_url: '["https://images.example/scooter.jpg"]',
  city: 'Dhangadhi',
  status: 'Active',
  is_approved: true,
  created_at: '2026-12-01T00:00:00Z',
};
const soldListing = { ...activeListing, id: soldId, title: 'Yamaha Ray ZR', status: 'Sold' };

function createResponse() {
  return {
    headers: {},
    statusCode: 200,
    body: '',
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(body) {
      this.body = body;
      return this;
    },
  };
}

test('SEO handlers return crawlable pages, useful unavailable states, and active-only sitemap URLs', async (t) => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.SUPABASE_URL;
  const originalAnonKey = process.env.SUPABASE_ANON_KEY;
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'test-anon-key';

  globalThis.fetch = async (input) => {
    const url = new URL(input);
    const idFilter = url.searchParams.get('id');
    const rows = idFilter
      ? [activeListing, soldListing].filter((listing) => idFilter === `eq.${listing.id}`)
      : [activeListing];
    return new Response(JSON.stringify(rows), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0',
      },
    });
  };

  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalUrl;
    if (originalAnonKey === undefined) delete process.env.SUPABASE_ANON_KEY;
    else process.env.SUPABASE_ANON_KEY = originalAnonKey;
  });

  let response = createResponse();
  await seoHandler({ method: 'GET', query: { type: 'category', slug: 'vehicles' } }, response);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['Content-Type'], /text\/html/);
  assert.match(response.body, /CollectionPage/);
  assert.match(response.body, /Honda Dio 2020/);
  assert.match(response.body, /canonical/);

  response = createResponse();
  await seoHandler({ method: 'GET', query: { type: 'listing', id: activeId } }, response);
  assert.equal(response.statusCode, 200);
  assert.match(response.body, /"@type":"Product"/);
  assert.ok(response.body.includes('"priceCurrency":"NPR"'));
  assert.match(response.body, /UsedCondition/);

  response = createResponse();
  await seoHandler({ method: 'GET', query: { type: 'listing', id: soldId } }, response);
  assert.equal(response.statusCode, 410);
  assert.match(response.body, /Honda Dio 2020/);

  response = createResponse();
  await seoHandler({ method: 'GET', query: { type: 'listing', id: missingId } }, response);
  assert.equal(response.statusCode, 404);
  assert.match(response.body, /Honda Dio 2020/);

  response = createResponse();
  await sitemapHandler({ method: 'GET' }, response);
  assert.equal(response.statusCode, 200);
  assert.match(response.headers['Content-Type'], /application\/xml/);
  assert.match(response.body, /\/category\/vehicles/);
  assert.match(response.body, /\/location\/dhangadhi/);
  assert.ok(response.body.includes(activeId));
  assert.ok(!response.body.includes(soldId));
});
