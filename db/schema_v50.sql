-- BEYLİKLER ÇAĞI - Demirci: yalnızca başlar, sopa yok
-- Balta başı ve kazma başı 2 demirden üretilir.
-- Balta = balta başı + kereste · Kazma = kazma başı + kereste
-- Sopa ürünü kaldırılır: sap yerine doğrudan kereste kullanılır.

-- Sopa tarifini ve ürününü kaldır
DELETE FROM uretim_tarifleri WHERE urun_id = 'sopa';
DELETE FROM yemek_etkileri WHERE item_id = 'sopa';
DELETE FROM giysi_etkileri WHERE item_id = 'sopa';
DELETE FROM inventory WHERE item_id = 'sopa';
DELETE FROM depo WHERE item_id = 'sopa';
DELETE FROM beylik_envanter WHERE item_id = 'sopa';
DELETE FROM items WHERE id = 'sopa';

-- Balta ve kazma: baş + kereste (sap keresteden gelir)
UPDATE uretim_tarifleri
   SET malzeme = '{"balta_basi": 1, "kereste": 1}', sure_gun = 1, gerek_guc = 60, gerek_zeka = 30
 WHERE meslek = 'demirci' AND urun_id = 'balta';

UPDATE uretim_tarifleri
   SET malzeme = '{"kazma_basi": 1, "kereste": 1}', sure_gun = 1, gerek_guc = 60, gerek_zeka = 30
 WHERE meslek = 'demirci' AND urun_id = 'kazma';

-- Başlar: 2 demir
UPDATE uretim_tarifleri
   SET malzeme = '{"demir": 2}', sure_gun = 1
 WHERE meslek = 'demirci' AND urun_id IN ('balta_basi', 'kazma_basi');

DO $$
DECLARE b TEXT; k TEXT; t INT;
BEGIN
  SELECT malzeme::text INTO b FROM uretim_tarifleri
   WHERE meslek='demirci' AND urun_id='balta';
  SELECT malzeme::text INTO k FROM uretim_tarifleri
   WHERE meslek='demirci' AND urun_id='kazma';
  SELECT COUNT(*) INTO t FROM items WHERE id='sopa';
  RAISE NOTICE 'schema_v50: başlar hazır — balta=%, kazma=%, sopa kaydı=%', b, k, t;
END $$;
