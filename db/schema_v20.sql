-- BEYLİKLER ÇAĞI - Envantere yemek ekle: balık, et, sebze, ekmek
-- Yemek yiyebilmen için her oyuncuya bu dört yiyecekten başlangıç stoğu verilir.
-- Hiç kaydı olmayan oyuncuya ekler; olanın miktarını düşürmez.

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balik', 'Balık', '🐟', 'yiyecek', 2),
 ('et',    'Et',    '🥩', 'yiyecek', 2),
 ('sebze', 'Sebze', '🥬', 'yiyecek', 1),
 ('ekmek', 'Ekmek', '🍞', 'yiyecek', 1)
ON CONFLICT (id) DO NOTHING;

-- Yemek etkileri de garanti altına alınsın (schema_v19 uygulanmadıysa)
CREATE TABLE IF NOT EXISTS yemek_etkileri (
  item_id  TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  karin    INT NOT NULL DEFAULT 0,
  guc      INT NOT NULL DEFAULT 0,
  zeka     INT NOT NULL DEFAULT 0,
  karizma  INT NOT NULL DEFAULT 0
);

INSERT INTO yemek_etkileri (item_id, karin, guc, zeka, karizma) VALUES
 ('et',    2, 2, 0, 0),
 ('balik', 2, 0, 2, 0),
 ('sebze', 1, 0, 1, 0),
 ('ekmek', 1, 0, 0, 0),
 ('misir', 1, 0, 0, 0),
 ('sut',   1, 0, 0, 0)
ON CONFLICT (item_id) DO UPDATE
  SET karin = EXCLUDED.karin, guc = EXCLUDED.guc,
      zeka = EXCLUDED.zeka, karizma = EXCLUDED.karizma;

-- Her oyuncuya dört yiyecekten birer miktar (yoksa ekle)
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, v.item_id, v.qty
FROM players p
CROSS JOIN (VALUES
  ('balik', 10),
  ('et',    10),
  ('sebze', 10),
  ('ekmek', 10)
) AS v(item_id, qty)
WHERE NOT EXISTS (
  SELECT 1 FROM inventory i WHERE i.player_id = p.id AND i.item_id = v.item_id
);

-- Kontrol kaydı
DO $$
DECLARE oyuncu INT; yemek INT;
BEGIN
  SELECT COUNT(*) INTO oyuncu FROM players;
  SELECT COUNT(*) INTO yemek FROM inventory
   WHERE item_id IN ('balik','et','sebze','ekmek');
  RAISE NOTICE 'schema_v20: oyuncu=%, envanterdeki yemek kaydı=%', oyuncu, yemek;
END $$;
