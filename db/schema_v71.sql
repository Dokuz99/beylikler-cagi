-- BEYLİKLER ÇAĞI · schema_v71
-- ORMAN İŞİ DÜZELTMESİ
-- Hata: "calismalar_urun_id_fkey" ihlali — orman işi kaydı items tablosunda
-- karşılığı olmayan bir ürün kimliği yazmaya çalışıyordu.
--
-- Sebep: kaynaklar.urun_id 'odun' olmuş, ama items tablosunda 'odun' kaydı
-- hiç oluşmamış (schema_v55 uygulanmadıysa). Ayrıca orman kaynağı hâlâ
-- 'kereste' gösterebiliyor ve kereste katalogdan silinmiş olabilir.

-- 1) ODUN ürünü her durumda katalogda olsun
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('odun', 'Odun', '🪵', 'hammadde', 3)
ON CONFLICT (id) DO NOTHING;

-- 2) KERESTE katalogda kalmasın (oyundan kaldırıldı)
--    ama önce ona bağlı kayıtları temizle ki yabancı anahtar patlamasın.
UPDATE kaynaklar      SET urun_id = 'odun' WHERE urun_id = 'kereste';
UPDATE calismalar     SET urun_id = 'odun' WHERE urun_id = 'kereste' AND teslim = FALSE;
DELETE FROM calismalar     WHERE urun_id = 'kereste';
DELETE FROM beylik_envanter WHERE item_id = 'kereste';
DELETE FROM inventory       WHERE item_id = 'kereste';
DELETE FROM pazar           WHERE item_id = 'kereste';
DELETE FROM items           WHERE id = 'kereste';

-- 3) Orman kaynağı ODUN göstersin
UPDATE kaynaklar SET urun_id = 'odun' WHERE tip = 'orman';

-- 4) Emniyet: kaynaklar tablosunda items'ta karşılığı olmayan ürün kalmasın
DO $$
DECLARE d INT;
BEGIN
  SELECT COUNT(*) INTO d FROM kaynaklar k
   WHERE NOT EXISTS (SELECT 1 FROM items i WHERE i.id = k.urun_id);
  IF d > 0 THEN
    RAISE NOTICE 'schema_v71: UYARI — % kaynakta geçersiz ürün var', d;
  END IF;
END $$;

DO $$
DECLARE o INT; k INT; orm INT;
BEGIN
  SELECT COUNT(*) INTO o   FROM items WHERE id = 'odun';
  SELECT COUNT(*) INTO k   FROM items WHERE id = 'kereste';
  SELECT COUNT(*) INTO orm FROM kaynaklar WHERE tip = 'orman' AND urun_id = 'odun';
  RAISE NOTICE 'schema_v71: katalogda odun=%, kereste=%, odun gösteren orman kaynağı=%', o, k, orm;
END $$;
