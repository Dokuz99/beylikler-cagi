-- BEYLİKLER ÇAĞI - Demirci: balta başı, kazma başı ve sopa
-- Balta ve kazma artık doğrudan demirden yapılmaz. Demirci önce parçaları
-- üretir: balta başı, kazma başı (2 demir) ve sopa (1 kereste).
-- Balta = balta başı + sopa · Kazma = kazma başı + sopa

-- Yeni parçalar katalogda olsun
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balta_basi', 'Balta Başı', '🔨', 'parca', 2),
 ('kazma_basi', 'Kazma Başı', '⛏️', 'parca', 2),
 ('sopa',       'Sopa',       '🪵', 'parca', 1)
ON CONFLICT (id) DO NOTHING;

-- Demirci tarifleri: parçalar
DELETE FROM uretim_tarifleri WHERE meslek = 'demirci' AND urun_id IN
  ('balta_basi', 'kazma_basi', 'sopa');

INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 -- Balta başı ve kazma başı: 2 demir
 ('demirci', 'balta_basi', '{"demir": 2}', 1, 80, 40),
 ('demirci', 'kazma_basi', '{"demir": 2}', 1, 80, 40),
 -- Sopa: 1 kereste
 ('demirci', 'sopa',       '{"kereste": 1}', 1, 40, 20)
ON CONFLICT (meslek, urun_id) DO UPDATE
  SET malzeme = EXCLUDED.malzeme, sure_gun = EXCLUDED.sure_gun,
      gerek_guc = EXCLUDED.gerek_guc, gerek_zeka = EXCLUDED.gerek_zeka;

-- Balta ve kazma: parçalardan birleştirilir (demir yerine baş + sopa)
UPDATE uretim_tarifleri
   SET malzeme = '{"balta_basi": 1, "sopa": 1}', sure_gun = 1, gerek_guc = 60, gerek_zeka = 30
 WHERE meslek = 'demirci' AND urun_id = 'balta';

UPDATE uretim_tarifleri
   SET malzeme = '{"kazma_basi": 1, "sopa": 1}', sure_gun = 1, gerek_guc = 60, gerek_zeka = 30
 WHERE meslek = 'demirci' AND urun_id = 'kazma';

-- Eksikse balta/kazma tarifini de ekle (eski kayıtlarda yoksa)
INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 ('demirci', 'balta', '{"balta_basi": 1, "sopa": 1}', 1, 60, 30),
 ('demirci', 'kazma', '{"kazma_basi": 1, "sopa": 1}', 1, 60, 30)
ON CONFLICT (meslek, urun_id) DO UPDATE
  SET malzeme = EXCLUDED.malzeme, sure_gun = EXCLUDED.sure_gun,
      gerek_guc = EXCLUDED.gerek_guc, gerek_zeka = EXCLUDED.gerek_zeka;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM uretim_tarifleri WHERE meslek='demirci';
  RAISE NOTICE 'schema_v48: demirci parçaları hazır — tarif=%', n;
END $$;
