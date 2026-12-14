-- BEYLİKLER ÇAĞI - Yeni başlangıç: 20 akçe, 2 ekmek, boş pazar
-- Aletler (kazma, balta) artık oyuncuya verilmez; yalnızca beylik
-- envanterinde bulunur ve beylik iş ilanlarıyla ödünç alınır.
-- Pazar boş başlar; ürünler oyuncuların satışlarıyla dolar.

INSERT INTO game_config (key, value, note) VALUES
 ('baslangic_akce',  '20', 'Yeni oyuncunun başlangıç akçesi'),
 ('baslangic_ekmek', '2',  'Yeni oyuncuya verilen ekmek (adet)')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- Beylik envanterine kazma ve balta koy (yoksa)
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 20
  FROM beyliks b
  CROSS JOIN (VALUES ('kazma'), ('balta')) AS v(item_id)
 WHERE NOT EXISTS (
   SELECT 1 FROM beylik_envanter be
    WHERE be.beylik_id = b.id AND be.item_id = v.item_id);

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM beylik_envanter WHERE item_id IN ('kazma','balta');
  RAISE NOTICE 'schema_v36: başlangıç 20 akçe/2 ekmek; beylik alet kaydı=%', n;
END $$;
