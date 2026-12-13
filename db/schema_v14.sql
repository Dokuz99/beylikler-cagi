-- BEYLİKLER ÇAĞI - Envantere alet ve ürün ekle (belirsiz ifade olmadan)
-- schema_v13.sql'deki ON CONFLICT ... DO UPDATE ifadesinde tablo adı
-- belirtilmediği için Postgres bu satırları belirsiz sayıp hata verebiliyordu.
-- Bu dosya aynı işi yapar, ama daha basit ve kesin biçimde:
-- önce "yoksa ekle", sonra "varsa en az şu kadar olsun".

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balta',    'Demir Balta', '🪓', 'alet',     2),
 ('kazma',    'Kazma',       '⛏️', 'alet',     2),
 ('olta',     'Olta',        '🎣', 'alet',     1),
 ('balik',    'Balık',       '🐟', 'yiyecek',  2),
 ('kereste',  'Kereste',     '🪵', 'hammadde', 3),
 ('tas',      'Taş',         '🪨', 'hammadde', 4)
ON CONFLICT (id) DO NOTHING;

-- 1) Aletler: hiç kaydı olmayan oyunculara ekle
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, v.item_id, 1
FROM players p
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM inventory i WHERE i.player_id = p.id AND i.item_id = v.item_id
);

-- 2) Ürünler: hiç kaydı olmayan oyunculara ekle
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, v.item_id, v.qty
FROM players p
CROSS JOIN (VALUES ('balik', 10), ('kereste', 10), ('tas', 5)) AS v(item_id, qty)
WHERE NOT EXISTS (
  SELECT 1 FROM inventory i WHERE i.player_id = p.id AND i.item_id = v.item_id
);

-- 3) Kaydı olup miktarı düşük kalanlara tamamla
UPDATE inventory i SET qty = 1
 WHERE i.item_id IN ('balta','kazma','olta') AND i.qty < 1;

UPDATE inventory i SET qty = v.qty
 FROM (VALUES ('balik', 10), ('kereste', 10), ('tas', 5)) AS v(item_id, qty)
 WHERE i.item_id = v.item_id AND i.qty < v.qty;

-- 4) Çadırı olmayanlara çadır ver
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, 'cadir_esya', 1
FROM players p
WHERE NOT EXISTS (
  SELECT 1 FROM inventory i WHERE i.player_id = p.id AND i.item_id = 'cadir_esya')
ON CONFLICT (player_id, item_id) DO NOTHING;

-- 5) Ne olduğunu loga yaz
DO $$
DECLARE oyuncu INT; alet INT; urun INT;
BEGIN
  SELECT COUNT(*) INTO oyuncu FROM players;
  SELECT COUNT(*) INTO alet FROM inventory WHERE item_id IN ('balta','kazma','olta');
  SELECT COUNT(*) INTO urun FROM inventory WHERE item_id IN ('balik','kereste','tas');
  RAISE NOTICE 'schema_v14: oyuncu=%, alet kaydı=%, ürün kaydı=%', oyuncu, alet, urun;
END $$;
