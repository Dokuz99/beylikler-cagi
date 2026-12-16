-- BEYLİKLER ÇAĞI · schema_v73
-- SUR (şehir surları): sancakbeyi önerir, bey onaylar.
-- 500 taş ile inşa edilir, şehrin savunmasına 100 savunma ekler.
-- Savaşlarda ve kuşatmalarda işe yarar.

-- 1) Beylikte sur değeri: 0 = sur yok, >0 = şehir savunması katkısı
ALTER TABLE beyliks ADD COLUMN IF NOT EXISTS sur INT NOT NULL DEFAULT 0;

-- 2) Sur inşası için yetki: sancakbeyi öneri sunar, bey onaylar
INSERT INTO gorev_yetkileri (gorev, islem, aciklama) VALUES
 ('sancakbeyi', 'sur', 'Sur insasi onerir (bey onaylar)')
ON CONFLICT (gorev, islem) DO UPDATE SET aciklama = EXCLUDED.aciklama;

-- 3) Ayarlar: taş maliyeti ve savunma katkısı
INSERT INTO game_config (key, value, note) VALUES
 ('sur_tas',     '500', 'Sur insasi icin gereken tas'),
 ('sur_savunma', '100', 'Surun sehre ekledigi savunma')
ON CONFLICT (key) DO NOTHING;

DO $$
DECLARE s INT; y INT;
BEGIN
  SELECT COUNT(*) INTO s FROM information_schema.columns
   WHERE table_name='beyliks' AND column_name='sur';
  SELECT COUNT(*) INTO y FROM gorev_yetkileri
   WHERE gorev='sancakbeyi' AND islem='sur';
  RAISE NOTICE 'schema_v73: beyliks.sur sutunu=%, sancakbeyi sur yetkisi=%', s, y;
END $$;
