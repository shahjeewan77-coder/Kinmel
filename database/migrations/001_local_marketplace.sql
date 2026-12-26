CREATE TABLE IF NOT EXISTS public.listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  price numeric NOT NULL,
  category text NOT NULL,
  image_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  city text,
  user_id uuid,
  phone text,
  is_approved boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'Active',
  sold_at timestamptz,
  negotiable boolean NOT NULL DEFAULT true,
  is_urgent boolean NOT NULL DEFAULT false,
  display_order integer NOT NULL DEFAULT 0,
  user_email text,
  is_hot_sale boolean NOT NULL DEFAULT false
);

ALTER TABLE public.listings
  ADD COLUMN IF NOT EXISTS is_hot_sale boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.listing_clicks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id uuid NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  owner_id uuid,
  viewer_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  viewer_email text
);

CREATE INDEX IF NOT EXISTS listings_created_at_idx
  ON public.listings (created_at DESC);

CREATE INDEX IF NOT EXISTS listings_hot_sales_idx
  ON public.listings (created_at DESC)
  WHERE is_hot_sale = true AND is_approved = true;

CREATE INDEX IF NOT EXISTS listing_clicks_created_at_idx
  ON public.listing_clicks (created_at DESC);
