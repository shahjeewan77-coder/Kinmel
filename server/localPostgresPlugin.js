import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { Pool } from 'pg';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EDITOR_ROLES = new Set(['owner', 'admin', 'editor']);
const PRIVILEGED_ROLES = new Set([...EDITOR_ROLES, 'responder']);
const EDITABLE_FIELDS = [
  'title',
  'description',
  'price',
  'category',
  'image_url',
  'city',
  'phone',
  'negotiable',
  'is_urgent',
  'display_order',
];
const LISTING_COLUMNS = [
  'title',
  'description',
  'price',
  'category',
  'image_url',
  'city',
  'user_id',
  'phone',
  'is_approved',
  'status',
  'sold_at',
  'negotiable',
  'is_urgent',
  'display_order',
  'user_email',
  'is_hot_sale',
];

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function sendJson(response, status, body) {
  response.statusCode = status;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

async function readJsonBody(request) {
  const chunks = [];
  let size = 0;

  for await (const chunk of request) {
    size += chunk.length;
    if (size > 1024 * 1024) throw httpError(413, 'Request body is too large.');
    chunks.push(chunk);
  }

  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw httpError(400, 'Request body must be a JSON object.');
    }
    return body;
  } catch (error) {
    if (error.status) throw error;
    throw httpError(400, 'Request body must be valid JSON.');
  }
}

function normalizeListingFields(body, { creating, role }) {
  const fields = {};

  for (const field of EDITABLE_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(body, field)) continue;
    const value = body[field];

    if (['title', 'description', 'category', 'city', 'phone'].includes(field)) {
      if (value !== null && typeof value !== 'string') {
        throw httpError(400, `${field} must be text.`);
      }
      fields[field] = field === 'title' || field === 'category' ? value?.trim() : value;
    } else if (field === 'price') {
      const price = Number(value);
      if (!Number.isFinite(price) || price < 0) throw httpError(400, 'price must be a non-negative number.');
      fields.price = price;
    } else if (field === 'image_url') {
      if (Array.isArray(value)) {
        if (!value.every((image) => typeof image === 'string')) {
          throw httpError(400, 'image_url must contain only image URLs.');
        }
        fields.image_url = JSON.stringify(value);
      } else if (value === null || typeof value === 'string') {
        fields.image_url = value;
      } else {
        throw httpError(400, 'image_url must be text or an array of URLs.');
      }
    } else if (field === 'negotiable' || field === 'is_urgent') {
      if (typeof value !== 'boolean') throw httpError(400, `${field} must be true or false.`);
      fields[field] = value;
    } else if (field === 'display_order') {
      const order = Number(value);
      if (!Number.isInteger(order)) throw httpError(400, 'display_order must be an integer.');
      fields.display_order = order;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    if (!['Active', 'Sold'].includes(body.status)) {
      throw httpError(400, 'status must be Active or Sold.');
    }
    fields.status = body.status;
    fields.sold_at = body.status === 'Sold' ? new Date().toISOString() : null;
  }

  if (!creating && Object.prototype.hasOwnProperty.call(body, 'is_approved')) {
    if (!EDITOR_ROLES.has(role) || typeof body.is_approved !== 'boolean') {
      throw httpError(403, 'Only editors, admins, and owners can approve listings.');
    }
    fields.is_approved = body.is_approved;
  }

  if (Object.prototype.hasOwnProperty.call(body, 'is_hot_sale')) {
    if (creating || !['owner', 'admin'].includes(role) || typeof body.is_hot_sale !== 'boolean') {
      throw httpError(403, 'Only admins and owners can change Hot Sales listings.');
    }
    fields.is_hot_sale = body.is_hot_sale;
  }

  if (creating) {
    if (!fields.title || !fields.category || fields.price === undefined) {
      throw httpError(400, 'title, category, and price are required.');
    }
  } else if (Object.keys(fields).length === 0) {
    throw httpError(400, 'No editable listing fields were provided.');
  }

  return fields;
}

function listingVisibleToActor(listing, actor) {
  const isOwner = actor.user && String(listing.user_id) === String(actor.user.id);
  const isPrivileged = PRIVILEGED_ROLES.has(actor.role);
  const wasSoldTooLongAgo = listing.status === 'Sold'
    && listing.sold_at
    && Date.now() - new Date(listing.sold_at).getTime() > 24 * 60 * 60 * 1000;

  return (listing.is_approved || isOwner || isPrivileged)
    && (!wasSoldTooLongAgo || isOwner || isPrivileged);
}

function createLocalPostgresPlugin(env) {
  const pool = new Pool({
    host: env.LOCAL_DB_HOST || 'localhost',
    port: Number(env.LOCAL_DB_PORT || 5432),
    database: env.LOCAL_DB_NAME || 'kinmel_local',
    user: env.LOCAL_DB_USER || undefined,
    password: env.LOCAL_DB_PASSWORD ?? '',
  });
  pool.on('error', (error) => console.error('Local PostgreSQL pool error:', error));
  let schemaPromise;
  const schemaUrl = new URL('../database/migrations/001_local_marketplace.sql', import.meta.url);

  async function ensureDatabase() {
    const missingConfiguration = [];
    if (!env.LOCAL_DB_USER) missingConfiguration.push('LOCAL_DB_USER');
    if (!env.LOCAL_DB_PASSWORD) {
      missingConfiguration.push('LOCAL_DB_PASSWORD');
    }
    if (missingConfiguration.length > 0) {
      throw httpError(
        503,
        `Set ${missingConfiguration.join(' and ')} in database/.env.local. Keep the database password private.`
      );
    }
    if (!schemaPromise) {
      schemaPromise = readFile(schemaUrl, 'utf8')
        .then((sql) => pool.query(sql))
        .catch((error) => {
          schemaPromise = null;
          throw error;
        });
    }
    await schemaPromise;
  }

  async function getActor(request) {
    const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return { user: null, role: 'user' };
    if (!env.VITE_SUPABASE_URL || !env.VITE_SUPABASE_ANON_KEY) {
      throw httpError(503, 'Supabase auth is not configured for local listing writes.');
    }

    const client = createClient(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) throw httpError(401, 'Sign in before changing listings.');

    const { data: roleRow, error: roleError } = await client
      .from('user_roles')
      .select('role')
      .eq('id', data.user.id)
      .maybeSingle();
    if (roleError) throw httpError(502, `Could not verify your marketplace role: ${roleError.message}`);

    return { user: data.user, role: String(roleRow?.role || 'user').toLowerCase() };
  }

  async function handleListingRoute(request, response, url, actor) {
    const segments = url.pathname.slice('/api/local/listings'.length).split('/').filter(Boolean);

    if (request.method === 'GET' && segments.length === 0) {
      const { rows: listings } = await pool.query(
        `SELECT *
         FROM public.listings
         WHERE ($1::boolean OR is_approved = true OR user_id = $2::uuid)
           AND ($1::boolean OR status IS DISTINCT FROM 'Sold'
                OR sold_at IS NULL OR sold_at >= now() - interval '24 hours')
         ORDER BY created_at DESC`,
        [PRIVILEGED_ROLES.has(actor.role), actor.user?.id || null]
      );
      const { rows: hotSales } = await pool.query(
        `SELECT *
         FROM public.listings
         WHERE is_hot_sale = true
           AND is_approved = true
           AND lower(coalesce(status, 'Active')) = 'active'
           AND category NOT ILIKE 'Rental:%'
         ORDER BY created_at DESC
         LIMIT 6`
      );
      sendJson(response, 200, { listings, hotSales });
      return;
    }

    if (segments.length === 1 && request.method === 'POST') {
      if (!actor.user) throw httpError(401, 'Sign in before creating a listing.');
      const body = await readJsonBody(request);
      const fields = normalizeListingFields(body, { creating: true, role: actor.role });
      const isEditor = EDITOR_ROLES.has(actor.role);
      const valuesByColumn = {
        ...fields,
        user_id: actor.user.id,
        is_approved: isEditor,
        status: 'Active',
        sold_at: null,
        user_email: actor.user.email || null,
        is_hot_sale: false,
      };
      const columns = LISTING_COLUMNS.filter((column) => Object.prototype.hasOwnProperty.call(valuesByColumn, column));
      const values = columns.map((column) => valuesByColumn[column]);
      const placeholders = columns.map((_, index) => `$${index + 1}`);
      const { rows } = await pool.query(
        `INSERT INTO public.listings (${columns.join(', ')})
         VALUES (${placeholders.join(', ')})
         RETURNING *`,
        values
      );
      sendJson(response, 201, { listing: rows[0] });
      return;
    }

    if (segments.length !== 1 || !UUID_PATTERN.test(segments[0])) {
      throw httpError(404, 'Listing not found.');
    }

    const listingId = segments[0];
    const { rows } = await pool.query('SELECT * FROM public.listings WHERE id = $1', [listingId]);
    const listing = rows[0];

    if (request.method === 'GET') {
      if (!listing || !listingVisibleToActor(listing, actor)) throw httpError(404, 'Listing not found.');
      sendJson(response, 200, { listing });
      return;
    }

    if (!listing) throw httpError(404, 'Listing not found.');
    const isAuthor = actor.user && String(listing.user_id) === String(actor.user.id);
    const isEditor = EDITOR_ROLES.has(actor.role);

    if (request.method === 'PATCH') {
      if (!actor.user) throw httpError(401, 'Sign in before changing listings.');
      const body = await readJsonBody(request);
      const fields = normalizeListingFields(body, { creating: false, role: actor.role });
      if (!isAuthor && !isEditor) {
        throw httpError(403, 'You do not have permission to change this listing.');
      }
      const values = Object.values(fields);
      const assignments = Object.keys(fields).map((field, index) => `${field} = $${index + 1}`);
      values.push(listingId);
      const { rows: updatedRows } = await pool.query(
        `UPDATE public.listings
         SET ${assignments.join(', ')}
         WHERE id = $${values.length}
         RETURNING *`,
        values
      );
      sendJson(response, 200, { listing: updatedRows[0] });
      return;
    }

    if (request.method === 'DELETE') {
      if (!actor.user) throw httpError(401, 'Sign in before deleting listings.');
      if (!isAuthor && actor.role !== 'owner') {
        throw httpError(403, 'Only the listing author or an owner can delete this listing.');
      }
      await pool.query('DELETE FROM public.listings WHERE id = $1', [listingId]);
      sendJson(response, 200, { deleted: true });
      return;
    }

    response.setHeader('Allow', 'GET, POST, PATCH, DELETE');
    throw httpError(405, 'Method not allowed.');
  }

  async function handleClickLogRoute(request, response, url, actor) {
    if (request.method === 'GET' && url.pathname === '/api/local/listing-clicks') {
      if (!PRIVILEGED_ROLES.has(actor.role)) throw httpError(403, 'You do not have permission to view listing analytics.');
      const { rows } = await pool.query(
        `SELECT clicks.id,
                clicks.created_at,
                clicks.viewer_id,
                clicks.viewer_email,
                CASE WHEN listings.id IS NULL THEN NULL ELSE json_build_object(
                  'id', listings.id,
                  'title', listings.title,
                  'price', listings.price,
                  'category', listings.category,
                  'city', listings.city,
                  'user_id', listings.user_id
                ) END AS listings
         FROM public.listing_clicks AS clicks
         LEFT JOIN public.listings ON listings.id = clicks.listing_id
         ORDER BY clicks.created_at DESC`
      );
      sendJson(response, 200, { clickLogs: rows });
      return;
    }

    if (request.method === 'POST' && url.pathname === '/api/local/listing-clicks') {
      if (!actor.user) throw httpError(401, 'Sign in before recording a listing view.');
      const { listingId } = await readJsonBody(request);
      if (typeof listingId !== 'string' || !UUID_PATTERN.test(listingId)) {
        throw httpError(400, 'A valid listing ID is required.');
      }
      const { rows: listings } = await pool.query(
        'SELECT id, user_id, is_approved, status, sold_at FROM public.listings WHERE id = $1',
        [listingId]
      );
      const listing = listings[0];
      if (!listing || !listingVisibleToActor(listing, actor)) throw httpError(404, 'Listing not found.');

      await pool.query(
        `INSERT INTO public.listing_clicks (listing_id, owner_id, viewer_id, viewer_email)
         VALUES ($1, $2, $3, $4)`,
        [listing.id, listing.user_id, actor.user.id, actor.user.email || null]
      );
      sendJson(response, 201, { recorded: true });
      return;
    }

    response.setHeader('Allow', 'GET, POST');
    throw httpError(405, 'Method not allowed.');
  }

  async function middleware(request, response, next) {
    const url = new URL(request.url, 'http://localhost');
    const isListingsRoute = url.pathname === '/api/local/listings'
      || url.pathname.startsWith('/api/local/listings/');
    const isClicksRoute = url.pathname === '/api/local/listing-clicks';
    if (!isListingsRoute && !isClicksRoute) return next();

    if (request.method === 'OPTIONS') {
      response.statusCode = 204;
      response.end();
      return;
    }

    try {
      await ensureDatabase();
      const actor = await getActor(request);
      if (isListingsRoute) {
        await handleListingRoute(request, response, url, actor);
      } else {
        await handleClickLogRoute(request, response, url, actor);
      }
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) console.error('Local PostgreSQL API error:', error);
      sendJson(response, status, { error: error.message || 'Local database request failed.' });
    }
  }

  function attach(server) {
    server.middlewares.use(middleware);
    server.httpServer?.once('close', () => pool.end());
  }

  return {
    name: 'kinmel-local-postgres-api',
    configureServer: attach,
  };
}

export { createLocalPostgresPlugin };
export { listingVisibleToActor, normalizeListingFields };
