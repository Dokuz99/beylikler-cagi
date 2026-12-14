-- BEYLİKLER ÇAĞI - Beylik envanterinde yalnızca belirli ürünler bulunur
-- İzinli liste: kazma, balta, olta, bıçak (alet) + ekmek, mısır, sebze (yiyecek)
-- Başka her ürün beylik envanterinden silinir.

-- 1) İzinsiz ürünleri temizle
DELETE FROM beylik_envanter
 WHERE item_id NOT IN ('kazma','balta','olta','bicak','ekmek','misir','sebze');

-- 2) Ürünler katalogda yoksa ekle
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('kazma', 'Kazma',       '⛏️', 'alet',    2),
 ('balta', 'Demir Balta', '🪓', 'alet',    2),
 ('olta',  'Olta',        '🎣', 'alet',    1),
 ('bicak', 'Bıçak',       '🔪', 'alet',    1),
 ('ekmek', 'Ekmek',       '🍞', 'yiyecek', 1),
 ('misir', 'Mısır',       '🌽', 'yiyecek', 1),
 ('sebze', 'Sebze',       '🥬', 'yiyecek', 1)
ON CONFLICT (id) DO NOTHING;

-- 3) Her beyliğe bu ürünlerden başlangıç stoğu koy (yoksa)
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, v.adet
  FROM beyliks b
  CROSS JOIN (VALUES
    ('kazma', 20), ('balta', 20), ('olta', 20), ('bicak', 20),
    ('ekmek', 50), ('misir', 50), ('sebze', 50)) AS v(item_id, adet)
 WHERE NOT EXISTS (
   SELECT 1 FROM beylik_envanter be
    WHERE be.beylik_id = b.id AND be.item_id = v.item_id);

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM beylik_envanter;
  RAISE NOTICE 'schema_v38: beylik envanteri sınırlandı — kayıt=%', n;
END $$;
