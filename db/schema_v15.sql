-- BEYLİKLER ÇAĞI - Pazara dört ürün: ekmek, balta, kazma, olta
-- Her biri 10 akçe, her birinden 1 adet. Her beyliğin pazarına ayrı ayrı eklenir.
-- Aynı beylik + aynı ürün + beylik satıcısı zaten varsa tekrar eklenmez.

-- Ürünler katalogda yoksa ekle
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('ekmek', 'Ekmek',       '🍞', 'yiyecek', 1),
 ('balta', 'Demir Balta', '🪓', 'alet',    2),
 ('kazma', 'Kazma',       '⛏️', 'alet',    2),
 ('olta',  'Olta',        '🎣', 'alet',    1)
ON CONFLICT (id) DO NOTHING;

-- Her beyliğin pazarına bu dört ürünü ekle: 10 akçe, 1 adet
-- [kaldirildi] INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 10, 1
FROM beyliks b
CROSS JOIN (VALUES ('ekmek'), ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici = 'beylik' AND p.item_id = v.item_id
);

-- Var olan kayıtların fiyat ve adedini istenen değere çek
-- [kaldirildi] UPDATE pazar SET fiyat = 10, adet = 1
 WHERE satici = 'beylik' AND item_id IN ('ekmek','balta','kazma','olta');

-- Beylik envanterine de koy (ilan verirken ödünç araç buradan çıkar)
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
  RAISE NOTICE 'schema_v15: pazardaki dört ürün satırı: %', toplam;
END $$;
