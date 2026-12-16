-- BEYLİKLER ÇAĞI · schema_v67
-- KERESTE oyundan kaldırılır; yerini ODUN alır.
-- Yan ürün mekaniği iptal edildi: odun işi yalnızca odun verir.

-- 1) Malzeme olarak kereste geçen tarifler odun kullanır
-- malzeme sutunu jsonb olabilir; once metne cevirip ceviririz
UPDATE uretim_tarifleri
   SET malzeme = REPLACE(malzeme::text, '"kereste"', '"odun"')::jsonb
 WHERE malzeme::text LIKE '%"kereste"%';

-- Emin olmak için tek tek (JSON sözdizimi bozulmuşsa diye)
UPDATE uretim_tarifleri SET malzeme = '{"odun": 1}' WHERE urun_id IN ('sopa', 'sepet');
UPDATE uretim_tarifleri SET malzeme = '{"odun": 2}' WHERE urun_id = 'kurek';
UPDATE uretim_tarifleri SET malzeme = '{"odun": 6}' WHERE urun_id = 'kayik';
UPDATE uretim_tarifleri SET malzeme = '{"odun": 3}' WHERE urun_id = 'kalkan';
UPDATE uretim_tarifleri SET malzeme = '{"balta_basi": 1, "odun": 1}' WHERE urun_id = 'balta';
UPDATE uretim_tarifleri SET malzeme = '{"kazma_basi": 1, "odun": 1}' WHERE urun_id = 'kazma';

-- 2) Nöbet görevi odun kullanır
UPDATE gorevler SET malzeme = REPLACE(malzeme, '"kereste"', '"odun"')
 WHERE malzeme LIKE '%"kereste"%';
UPDATE gorevler SET malzeme = '{"odun": 1, "bicak": 1}'
 WHERE tip = 'nobet' AND malzeme IS NOT NULL;

-- 3) Bekleme işleri: odunun çıktısı odun kalır, yan ürün kaldırılır
UPDATE kaynaklar SET yan_urun = NULL, yan_oran = NULL WHERE tip = 'orman';

-- 4) Kereste katalogdan ve envanterlerden çıkar
DELETE FROM beylik_envanter WHERE item_id = 'kereste';
DELETE FROM inventory        WHERE item_id = 'kereste';
DELETE FROM pazar             WHERE item_id = 'kereste';
DELETE FROM items            WHERE id = 'kereste';

-- 5) Yan ürün ayarı kaldırılır
DELETE FROM game_config WHERE key IN ('odun_yan_urun_oran', 'odun_yan_urun');

-- 6) Yeşilova ve kaynak tanımları odun üzerinden güncellenir
UPDATE kaynaklar SET urun_id = 'odun' WHERE tip = 'orman' AND urun_id = 'kereste';

-- beyliks.aciklama sutunu her kurulumda olmayabilir; varsa cevirilir.
-- Sutun yoksa bu blok sessizce atlanir (hata vermez).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_name = 'beyliks' AND column_name = 'aciklama') THEN
    UPDATE beyliks SET aciklama = REPLACE(aciklama, 'Kereste', 'Odun')
     WHERE aciklama LIKE '%Kereste%';
    UPDATE beyliks SET aciklama = REPLACE(aciklama, 'kereste', 'odun')
     WHERE aciklama LIKE '%kereste%';
  END IF;
END $$;

DO $$
DECLARE kalan INT; tarif INT; env INT;
BEGIN
  SELECT COUNT(*) INTO kalan FROM items WHERE id = 'kereste';
  SELECT COUNT(*) INTO tarif FROM uretim_tarifleri WHERE malzeme LIKE '%kereste%';
  SELECT COUNT(*) INTO env   FROM inventory WHERE item_id = 'kereste';
  RAISE NOTICE 'schema_v67: katalogda kereste=%, kereste kullanan tarif=%, envanterde kereste=%',
    kalan, tarif, env;
END $$;
