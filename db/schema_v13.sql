-- BEYLİKLER ÇAĞI - Oyuncuların envanterine doğrudan ürün ve alet ekle
-- Pazarı beklemeden iş yapabilmen için: balta, kazma, olta ve başlangıç ürünleri.
-- Her oyuncuya bir kez eklenir; ikinci kez çalıştığında adet şişmez.

-- Aletler ve ürünler katalogda yoksa ekle
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balta',   'Demir Balta', '🪓', 'alet',     2),
 ('kazma',   'Kazma',       '⛏️', 'alet',     2),
 ('olta',    'Olta',        '🎣', 'alet',     1),
 ('balik',   'Balık',       '🐟', 'yiyecek',  2),
 ('kereste', 'Kereste',     '🪵', 'hammadde', 3),
 ('tas',     'Taş',         '🪨', 'hammadde', 4),
 ('cadir_esya','Çadır',     '⛺', 'konut',  100)
ON CONFLICT (id) DO NOTHING;

-- Her oyuncuya aletler: balta, kazma, olta (birer adet)
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, v.item_id, 1
FROM players p
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
ON CONFLICT (player_id, item_id) DO UPDATE
  SET qty = GREATEST(inventory.qty, 1);

-- Her oyuncuya başlangıç ürünleri
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, v.item_id, v.qty
FROM players p
CROSS JOIN (VALUES
  ('balik',   10),
  ('kereste', 10),
  ('tas',      5)
) AS v(item_id, qty)
ON CONFLICT (player_id, item_id) DO UPDATE
  SET qty = GREATEST(inventory.qty, EXCLUDED.qty);

-- Çadır eşyası olmayanlara çadır ver (konut kurmak için gerekli)
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, 'cadir_esya', 1
FROM players p
WHERE NOT EXISTS (
  SELECT 1 FROM inventory i WHERE i.player_id = p.id AND i.item_id = 'cadir_esya')
  AND NOT EXISTS (
  SELECT 1 FROM konutlar k WHERE k.player_id = p.id)
ON CONFLICT (player_id, item_id) DO NOTHING;

-- Kontrol kaydı
DO $$
DECLARE alet INT; urun INT;
BEGIN
  SELECT COUNT(*) INTO alet FROM inventory WHERE item_id IN ('balta','kazma','olta');
  SELECT COUNT(*) INTO urun FROM inventory WHERE item_id IN ('balik','kereste','tas');
  RAISE NOTICE 'schema_v13: envanterdeki alet kaydı: %, ürün kaydı: %', alet, urun;
END $$;
