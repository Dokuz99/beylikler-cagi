-- BEYLİKLER ÇAĞI - Zümrüt simgesi: kalp yerine yeşil taş
-- Katalogdaki simge güncellenir; oyun içi listeler bunu okur.
UPDATE items SET simge = '🟩' WHERE id = 'zumrut' AND simge <> '🟩';

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM items WHERE id = 'zumrut';
  RAISE NOTICE 'schema_v35: zümrüt simgesi güncellendi — kayıt=%', n;
END $$;
