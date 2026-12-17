-- Link the real product photos in frontend/public/product-images/ to the demo products.
--
-- * Matched by exact product name + brand; each photo was checked by eye to show the same
--   kind of item, with no other brand's label on it.
-- * Sets catalog.store_products.image_url for every store listing of that product.
-- * Only fills listings that have NO image yet (image_url IS NULL), so a photo a business
--   owner uploaded through the dashboard is never overwritten.
-- * Safe to run again: a second run changes nothing.
--
-- Runs automatically on every `docker compose up` (scripts/bootstrap.py, migrate container).
-- Run by hand:  docker compose exec -T postgres psql -U stocksync -d stocksync -v ON_ERROR_STOP=1 < backend/scripts/set_product_photos.sql

BEGIN;

CREATE TEMP TABLE photo_map (name text, brand text, url text) ON COMMIT DROP;
INSERT INTO photo_map (name, brand, url) VALUES
  ('Bananas (Lakatan)', '',             '/product-images/fruits/banana-bunch.jpg'),
  ('Garlic',            '',             '/product-images/vegetables/garlic.jpg'),
  ('Red Onions',        '',             '/product-images/vegetables/onion-red.jpg'),
  ('Tomatoes',          '',             '/product-images/vegetables/tomato.jpg'),
  ('Fresh Bangus',      '',             '/product-images/fish-and-seafood/bangus.jpg'),
  ('Fresh Eggs',        'Bounty Fresh', '/product-images/dairy-products/eggs.jpg'),
  ('Butter',            'Anchor',       '/product-images/dairy-products/butter.jpg'),
  ('Fresh Milk',        'Magnolia',     '/product-images/dairy-products/milk.jpg'),
  ('Rolled Oats',       'Quaker',       '/product-images/rice-and-grains/oats.jpg'),
  ('Bottled Water',     'Absolute',     '/product-images/beverages/bottled-water.jpg'),
  ('Coca-Cola',         'Coca-Cola',    '/product-images/beverages/soft-drink.jpg'),
  ('Corned Beef',       'Argentina',    '/product-images/canned-goods/corned-beef.jpg'),
  ('Bath Soap',         'Safeguard',    '/product-images/grocery-and-household/soap.jpg');

-- Stop if any photo does not match exactly one product (typo, renamed product, duplicates).
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(m.name || ' (' || cnt || ' matches)', ', ') INTO bad
  FROM (SELECT m.name, count(p.id) AS cnt
          FROM photo_map m
          LEFT JOIN catalog.products p ON p.name = m.name AND coalesce(p.brand, '') = m.brand
         GROUP BY m.name) m
  WHERE cnt <> 1;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Photo mapping does not match exactly one product: %', bad; END IF;
END $$;

UPDATE catalog.store_products sp
   SET image_url = m.url
  FROM catalog.products p
  JOIN photo_map m ON p.name = m.name AND coalesce(p.brand, '') = m.brand
 WHERE sp.product_id = p.id
   AND sp.image_url IS NULL
   -- Only the invented demo stores get bundled photos. A real seller's listing never receives a photo it
   -- did not upload: it shows "Photo pending" until the store photographs the actual item.
   AND sp.store_id IN (SELECT store_id FROM catalog.store_directory WHERE is_demo);

-- Report: listings per product that now show each photo.
SELECT p.name, coalesce(p.brand, '') AS brand, sp.image_url, count(*) AS listings
  FROM catalog.store_products sp
  JOIN catalog.products p ON p.id = sp.product_id
 WHERE sp.image_url LIKE '/product-images/%'
 GROUP BY 1, 2, 3
 ORDER BY 1;

COMMIT;
