-- BEYLİKLER ÇAĞI · schema_v68
-- KÜMES, Beylik Merkezi'nde satılan bir yer oldu.
-- beylik_satis tablosundaki tür kısıtı kereste/odun değil, kümes içermiyordu;
-- kümes satın alındığında 'kumes' türü yazılmak istenince kısıt patlıyordu.
-- Kısıt yeniden kurulur: kümes eklenir, tür listesi tamamlanır.

ALTER TABLE beylik_satis DROP CONSTRAINT IF EXISTS beylik_satis_tur_check;

ALTER TABLE beylik_satis
  ADD CONSTRAINT beylik_satis_tur_check
  CHECK (tur IN ('tarla','agil','kumes','tavuk','koyun','inek','dana'));

-- Kümesin satış adedi ayarı (tarla ve ağıl adetsizdir, kümes de adetsiz:
-- her oyuncu limiti kadar alabilir). Yine de ilan sayısı tutulsun diye
-- satış kaydı 'kumes' türüyle tutulur.
INSERT INTO game_config (key, value) VALUES
  ('adet_kumes', '20')
ON CONFLICT (key) DO NOTHING;

-- Kümes fiyatı tanımlı değilse 0 yazılır: 0 ise ağıl fiyatının yarısı
-- olarak hesaplanır (sunucu tarafı).
INSERT INTO game_config (key, value) VALUES ('kumes_fiyat', '0')
ON CONFLICT (key) DO NOTHING;

DO $$
DECLARE kisit TEXT;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO kisit
    FROM pg_constraint WHERE conname = 'beylik_satis_tur_check';
  RAISE NOTICE 'schema_v68: beylik_satis tur kisiti = %', COALESCE(kisit, 'YOK');
END $$;
