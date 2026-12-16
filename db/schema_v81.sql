-- BEYLİKLER ÇAĞI · schema_v81
-- KÜREK oyundan kaldırılır. Balık tutmak için olta ya da kayık yeterlidir.
-- Sandal artık küreksiz çalışır.

-- 1) Kürek envanterlerden ve pazardan çıkarılır
DELETE FROM inventory        WHERE item_id = 'kurek';
DELETE FROM beylik_envanter  WHERE item_id = 'kurek';
DELETE FROM pazar            WHERE item_id = 'kurek';

-- 2) Marangoz tarifi silinir
DELETE FROM uretim_tarifleri WHERE urun_id = 'kurek';
DELETE FROM yemek_etkileri   WHERE item_id = 'kurek';
DELETE FROM giysi_etkileri   WHERE item_id = 'kurek';

-- 3) Katalogdan çıkarılır (artık üretilemez ve satılamaz)
DELETE FROM items WHERE id = 'kurek';

DO $$
DECLARE k INT; t INT; e INT;
BEGIN
  SELECT COUNT(*) INTO k FROM items WHERE id = 'kurek';
  SELECT COUNT(*) INTO t FROM uretim_tarifleri WHERE urun_id = 'kurek';
  SELECT COUNT(*) INTO e FROM inventory WHERE item_id = 'kurek';
  RAISE NOTICE 'schema_v81: katalogda kurek=%, kurek tarifi=%, envanterde kurek=%', k, t, e;
END $$;
