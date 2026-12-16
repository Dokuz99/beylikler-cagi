-- BEYLİKLER ÇAĞI · schema_v79
-- SUR İŞ İLANI DÜZELTMESİ
--
-- Sorun: sur ilanı is_turu='sur' ile açılıyordu, ama bazı kurulumlarda
-- ilanlar tablosunda is_turu sütunu hiç yok (schema_v28 uygulanmamış).
-- Sütun yoksa okuma boş dönüyor, sur ilanı "maden ilanı" sayılıyor;
-- taş düşmüyor, sayaç ilerlemiyor, 10. işçide sur kurulmuyordu.
--
-- Çözüm: eksik sütunlar burada eklenir VE sur ilanı artık tip='sur' ile
-- açılır; tip kısıtı 'sur' değerini kabul edecek şekilde genişletilir.

-- 1) Eksik sütunlar (schema_v28 uygulanmamışsa)
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS is_turu TEXT;
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS hedef_urun TEXT;

-- 2) tip kısıtını genişlet: sur, nobet ve balik da geçerli olsun
ALTER TABLE ilanlar DROP CONSTRAINT IF EXISTS ilanlar_tip_check;
ALTER TABLE ilanlar ADD CONSTRAINT ilanlar_tip_check
  CHECK (tip IN ('odun','maden','tarla','agil','sur','nobet','balik'));

-- 3) Mevcut sur ilanlarını yeni tipe çevir
UPDATE ilanlar SET tip = 'sur' WHERE is_turu = 'sur' AND tip <> 'sur';

-- 4) Sur ayarları
INSERT INTO game_config (key, value, note) VALUES
 ('sur_tas',      '500', 'Sur insasi icin gereken toplam tas'),
 ('sur_iscileri', '10',  'Sur icin gereken isci sayisi'),
 ('sur_tas_isci', '50',  'Isci basina harcanan tas'),
 ('sur_savunma',  '100', 'Surun sehre ekledigi savunma')
ON CONFLICT (key) DO NOTHING;

DO $$
DECLARE s INT; t INT;
BEGIN
  SELECT COUNT(*) INTO s FROM information_schema.columns
   WHERE table_name='ilanlar' AND column_name='is_turu';
  SELECT COUNT(*) INTO t FROM ilanlar WHERE tip='sur';
  RAISE NOTICE 'schema_v79: is_turu sutunu=%, sur tipinde ilan=%', s, t;
END $$;
