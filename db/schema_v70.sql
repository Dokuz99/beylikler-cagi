-- BEYLİKLER ÇAĞI · schema_v70
-- Envanter taşıma sınırı 200/250 yerine 50 birim olur.
-- Ayrıca ağırlık toplamı ondalıklı gelir (7 kg gibi), yuvarlanmaz.

UPDATE game_config SET value = '50' WHERE key = 'envanter_limit';

INSERT INTO game_config (key, value, aciklama) VALUES
  ('envanter_limit', '50', 'Oyuncunun taşıyabildiği toplam birim (kg)')
ON CONFLICT (key) DO UPDATE SET value = '50';

DO $$
DECLARE v TEXT;
BEGIN
  SELECT value INTO v FROM game_config WHERE key = 'envanter_limit';
  RAISE NOTICE 'schema_v70: envanter sınırı = % birim', COALESCE(v, 'YOK');
END $$;
