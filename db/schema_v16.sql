-- BEYLİKLER ÇAĞI - Pazara yalnızca eksik kayıtları ekle (stok tazeleme YOK)
-- Kural: ekmek, balta, kazma ve olta her beyliğin pazarına bir kez eklenir,
-- 10 akçeden 1 adet. Biri satın alırsa yerine yenisi gelmez; stok oyuncular
-- tarafından tüketilir. Yeni kayıtta da aynı kayıtlar hazır olduğu için
-- yeni oyuncu bunları pazarda bulur.

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('ekmek', 'Ekmek',       '🍞', 'yiyecek', 1),
 ('balta', 'Demir Balta', '🪓', 'alet',    2),
 ('kazma', 'Kazma',       '⛏️', 'alet',    2),
 ('olta',  'Olta',        '🎣', 'alet',    1)
ON CONFLICT (id) DO NOTHING;

-- Eksik olan satırları ekle: üç beylik x dört ürün = 12 satır
-- [kaldirildi] INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 10, 1
FROM beyliks b
CROSS JOIN (VALUES ('ekmek'), ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici = 'beylik' AND p.item_id = v.item_id
);

-- Beyliğin envanterinde ödünç verilecek alet bulunsun (ilanlar için)
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 2
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
ON CONFLICT (beylik_id, item_id) DO NOTHING;

-- Kontrol kaydı
DO $$
DECLARE toplam INT;
BEGIN
  SELECT COUNT(*) INTO toplam FROM pazar
   WHERE satici='beylik' AND item_id IN ('ekmek','balta','kazma','olta') AND adet > 0;
  RAISE NOTICE 'schema_v16: pazardaki dört ürün satırı: % (satılanlar geri gelmez)', toplam;
END $$;
