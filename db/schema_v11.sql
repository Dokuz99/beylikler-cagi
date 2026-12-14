-- BEYLİKLER ÇAĞI - Pazarı zorla doldur: aletler her zaman satışta olsun
-- schema_v10.sql uygulanmadıysa ya da ilanlar tükendiyse bu dosya tamamlar.

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balta', 'Demir Balta', '🪓', 'alet', 2),
 ('kazma', 'Kazma',       '⛏️', 'alet', 2),
 ('olta',  'Olta',        '🎣', 'alet', 1)
ON CONFLICT (id) DO NOTHING;

-- Her beyliğe, her alet için bir satıcı kaydı: yoksa ekle
-- [kaldirildi] INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 10, 50
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici = 'beylik' AND p.item_id = v.item_id
);

-- Tükenen alet ilanlarını yeniden doldur
-- [kaldirildi] UPDATE pazar SET adet = 50, fiyat = 10
 WHERE satici = 'beylik' AND item_id IN ('balta', 'kazma', 'olta') AND adet < 50;

-- Beylik envanterine alet (ilan verirken ödünç araç buradan çıkar)
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 10
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
ON CONFLICT (beylik_id, item_id) DO NOTHING;

-- Kontrol: kaç ilan var (log için)
DO $$
DECLARE toplam INT;
BEGIN
  SELECT COUNT(*) INTO toplam FROM pazar WHERE satici='beylik' AND adet > 0;
  RAISE NOTICE 'Pazardaki beylik ilanı sayısı: %', toplam;
END $$;
