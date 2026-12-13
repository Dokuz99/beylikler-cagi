-- BEYLİKLER ÇAĞI - Envantere alet ve ürünleri tek seferde ekle
-- Balta, kazma, olta her oyuncuda bulunur; ayrıca küçük bir başlangıç stoğu.
-- Hiç kaydı olmayan oyuncuya ekler, olanın miktarını düşürmez.

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balta',   'Demir Balta', '🪓', 'alet',     2),
 ('kazma',   'Kazma',       '⛏️', 'alet',     2),
 ('olta',    'Olta',        '🎣', 'alet',     1),
 ('ekmek',   'Ekmek',       '🍞', 'yiyecek',  1),
 ('balik',   'Balık',       '🐟', 'yiyecek',  2),
 ('kereste', 'Kereste',     '🪵', 'hammadde', 3),
 ('tas',     'Taş',         '🪨', 'hammadde', 4)
ON CONFLICT (id) DO NOTHING;

-- Aletler: her oyuncuya birer adet
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, v.item_id, 1
FROM players p
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM inventory i WHERE i.player_id = p.id AND i.item_id = v.item_id
);

-- Ürünler: her oyuncuya başlangıç stoğu
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, v.item_id, v.qty
FROM players p
CROSS JOIN (VALUES ('ekmek', 2), ('balik', 5), ('kereste', 5), ('tas', 3))
  AS v(item_id, qty)
WHERE NOT EXISTS (
  SELECT 1 FROM inventory i WHERE i.player_id = p.id AND i.item_id = v.item_id
);

-- Kaydı olup miktarı sıfır kalanları düzelt (envanter kuralı sıfıra izin vermez)
UPDATE inventory SET qty = 1 WHERE item_id IN ('balta','kazma','olta') AND qty < 1;

DO $$
DECLARE oyuncu INT; alet INT; urun INT;
BEGIN
  SELECT COUNT(*) INTO oyuncu FROM players;
  SELECT COUNT(*) INTO alet FROM inventory WHERE item_id IN ('balta','kazma','olta');
  SELECT COUNT(*) INTO urun FROM inventory WHERE item_id IN ('ekmek','balik','kereste','tas');
  RAISE NOTICE 'schema_v18: oyuncu=%, alet kaydı=%, ürün kaydı=%', oyuncu, alet, urun;
END $$;
