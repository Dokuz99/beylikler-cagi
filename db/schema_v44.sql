-- BEYLİKLER ÇAĞI - Et ve but porsiyonlanmadan yenmez
-- Kesimden çıkan 'et' ve 'but' çiğdir; kasap bunları porsiyona çevirir.
-- Yeme listesinden çıkarılırlar: yemek_etkileri kaydı olmayan ürün yenmez.

DELETE FROM yemek_etkileri WHERE item_id IN ('et', 'but');

-- İnek ve dana kesiminden çıkan 'et' artık çiğ ettir; adı da bunu söylesin
UPDATE items SET ad = 'Çiğ Et', kategori = 'hammadde'
 WHERE id = 'et' AND EXISTS (SELECT 1 FROM items WHERE id = 'et_porsiyon');
UPDATE items SET kategori = 'hammadde'
 WHERE id = 'but' AND EXISTS (SELECT 1 FROM items WHERE id = 'tavuk_porsiyon');

-- Porsiyonlar yenilebilir kalır
INSERT INTO yemek_etkileri (item_id, karin, guc, zeka, karizma) VALUES
 ('et_porsiyon',    2, 2, 0, 0),
 ('tavuk_porsiyon', 1, 1, 0, 0)
ON CONFLICT (item_id) DO UPDATE
  SET karin = EXCLUDED.karin, guc = EXCLUDED.guc,
      zeka = EXCLUDED.zeka, karizma = EXCLUDED.karizma;

-- Mevcut oyuncuların elindeki çiğ et ve but artık yenmez; envanterde kalır,
-- kasaba satılabilir ya da porsiyona çevrilebilir.

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM yemek_etkileri WHERE item_id IN ('et','but');
  RAISE NOTICE 'schema_v44: çiğ et ve but yeme listesinden çıkarıldı — kalan kayıt=%', n;
END $$;
