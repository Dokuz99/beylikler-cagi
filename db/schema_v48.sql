-- BEYLİKLER ÇAĞI - Demirci: balta başı ve kazma başı
-- Balta ve kazma doğrudan demirden yapılmaz. Demirci önce başları
-- üretir: balta başı ve kazma başı (her biri 2 demir).
-- Balta = balta başı + kereste · Kazma = kazma başı + kereste

-- Yeni parçalar katalogda olsun
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balta_basi', 'Balta Başı', '🔨', 'parca', 2),
 ('kazma_basi', 'Kazma Başı', '⛏️', 'parca', 2),
ON CONFLICT (id) DO NOTHING;

-- Demirci tarifleri: parçalar
DELETE FROM uretim_tarifleri WHERE meslek = 'demirci' AND urun_id IN
  ('balta_basi', 'kazma_basi');

INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 -- Balta başı ve kazma başı: 2 demir
 ('demirci', 'balta_basi', '{"demir": 2}', 1, 80, 40),
 ('demirci', 'kazma_basi', '{"demir": 2}', 1, 80, 40),
 -- Sopa: 1 kereste
ON CONFLICT (meslek, urun_id) DO UPDATE
  SET malzeme = EXCLUDED.malzeme, sure_gun = EXCLUDED.sure_gun,
      gerek_guc = EXCLUDED.gerek_guc, gerek_zeka = EXCLUDED.gerek_zeka;

-- Balta ve kazma: baş + kereste ile birleştirilir
UPDATE uretim_tarifleri
   SET malzeme = '{"balta_basi": 1, "kereste": 1}', sure_gun = 1, gerek_guc = 60, gerek_zeka = 30
 WHERE meslek = 'demirci' AND urun_id = 'balta';

UPDATE uretim_tarifleri
   SET malzeme = '{"kazma_basi": 1, "kereste": 1}', sure_gun = 1, gerek_guc = 60, gerek_zeka = 30
 WHERE meslek = 'demirci' AND urun_id = 'kazma';

-- Eksikse balta/kazma tarifini de ekle (eski kayıtlarda yoksa)
INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 ('demirci', 'balta', '{"balta_basi": 1, "kereste": 1}', 1, 60, 30),
 ('demirci', 'kazma', '{"kazma_basi": 1, "kereste": 1}', 1, 60, 30)
ON CONFLICT (meslek, urun_id) DO UPDATE
  SET malzeme = EXCLUDED.malzeme, sure_gun = EXCLUDED.sure_gun,
      gerek_guc = EXCLUDED.gerek_guc, gerek_zeka = EXCLUDED.gerek_zeka;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM uretim_tarifleri WHERE meslek='demirci';
  RAISE NOTICE 'schema_v48: demirci parçaları hazır — tarif=%', n;
END $$;
