-- BEYLİKLER ÇAĞI · schema_v69
-- Hayvanın GÜNÜ: alındığı gün 0, ertesi gün 1.
-- Ürün ancak 1 günlükken alınır; verim günle artar (ne kadar beklerse o kadar).

-- 1) Alınma zamanı: yaş hesabının temeli
ALTER TABLE hayvanlar ADD COLUMN IF NOT EXISTS alindi TIMESTAMPTZ NOT NULL DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_hayvanlar_alindi ON hayvanlar (agil_id, tur, alindi);

-- 2) Olgunlaşma: tür başına en fazla kaç gün sayılır
INSERT INTO game_config (key, value, aciklama) VALUES
  ('tavuk_olgun_gun', '6', 'Tavuğun sayılan en fazla günü'),
  ('koyun_olgun_gun', '6', 'Koyunun sayılan en fazla günü'),
  ('inek_olgun_gun',  '6', 'İneğin sayılan en fazla günü'),
  ('dana_olgun_gun',  '6', 'Dananın sayılan en fazla günü (danada 1/6 gibi)'),
  ('hayvan_olgun_gun', '1', 'Ürün alınması için gereken en az gün')
ON CONFLICT (key) DO NOTHING;

-- 3) Gün verim çarpanı: 1. gün 1.00 · her gün +0.35 · 6. gün 2.75
INSERT INTO game_config (key, value, aciklama) VALUES
  ('hayvan_gun_1', '1.00', '1 günlük hayvanın verim çarpanı'),
  ('hayvan_gun_2', '1.35', '2 günlük hayvanın verim çarpanı'),
  ('hayvan_gun_3', '1.70', '3 günlük hayvanın verim çarpanı'),
  ('hayvan_gun_4', '2.05', '4 günlük hayvanın verim çarpanı'),
  ('hayvan_gun_5', '2.40', '5 günlük hayvanın verim çarpanı'),
  ('hayvan_gun_6', '2.75', '6 günlük hayvanın verim çarpanı')
ON CONFLICT (key) DO NOTHING;

-- 4) Mevcut hayvanların alınma anı yoksa bugüne yazılır (yaş 0'dan başlar)
UPDATE hayvanlar SET alindi = now() WHERE alindi IS NULL;

DO $$
DECLARE n INT; a INT;
BEGIN
  SELECT COUNT(*) INTO n FROM game_config WHERE key LIKE 'hayvan\_gun\_%';
  SELECT COUNT(*) INTO a FROM hayvanlar WHERE alindi IS NULL;
  RAISE NOTICE 'schema_v69: gün çarpanı ayarı=%, alınma anı boş hayvan=%', n, a;
END $$;
