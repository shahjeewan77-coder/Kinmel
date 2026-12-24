import { createClient } from '@supabase/supabase-js';

export function createPublicSupabaseClient() {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Missing Supabase URL or anon key environment variable');
  }

  return createClient(supabaseUrl, supabaseKey);
}

export async function getActiveListings(supabase) {
  const listings = [];
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from('listings')
      .select('id, title, description, price, category, image_url, created_at, city, status, is_approved')
      .eq('is_approved', true)
      .in('status', ['Active', 'active'])
      .order('created_at', { ascending: false })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    listings.push(...(data || []));
    if (!data || data.length < pageSize) return listings;
  }
}

export async function getPublicListing(supabase, id) {
  const { data, error } = await supabase
    .from('listings')
    .select('id, title, description, price, category, image_url, created_at, city, status, is_approved')
    .eq('id', id)
    .eq('is_approved', true)
    .maybeSingle();

  if (error) throw error;
  return data;
}
