-- BEYLİKLER ÇAĞI - Pazarı koşulsuz doldur
-- Önceki dosyalar "varsa dokunma" mantığıyla yazılmıştı; bu dosya
-- her beyliğin pazarına aletleri ve kendi ürününü doğrudan ekler.
-- Aynı kayıt iki kez eklenmesin diye tekillik kontrolü yalnızca
-- aynı beylik + aynı ürün + aynı satıcı için yapılır.

-- Aletler katalogda yoksa ekle
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balta', 'Demir Balta', '🪓', 'alet', 2),
 ('kazma', 'Kazma',       '⛏️', 'alet', 2),
 ('olta',  'Olta',        '🎣', 'alet', 1)
ON CONFLICT (id) DO NOTHING;

-- Her beyliğin envanterinde alet olsun (ilan verirken ödünç araç buradan çıkar)
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 10
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
ON CONFLICT (beylik_id, item_id) DO UPDATE SET qty = GREATEST(beylik_envanter.qty, 10);

-- Pazara aletleri ekle: aynı beylik + aynı ürün + beylik satıcısı yoksa
-- [kaldirildi] INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 10, 50
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici = 'beylik' AND p.item_id = v.item_id
);

-- Tükenmiş alet ilanlarını doldur
-- [kaldirildi] UPDATE pazar SET adet = 50
 WHERE satici = 'beylik' AND item_id IN ('balta','kazma','olta') AND adet < 50;

-- Beyliğin kendi ürünleri (Karasu: balık+altın, Yeşilova: kereste+zümrüt, Taşhisar: taş+gümüş)
-- [kaldirildi] INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT k.beylik_id, 'beylik', k.urun_id, 15, 20
FROM kaynaklar k
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = k.beylik_id AND p.satici = 'beylik' AND p.item_id = k.urun_id
);

INSERT INTO game_config (key, value, note) VALUES
 ('arac_baslangic_fiyat', '10', 'Balta, kazma ve oltanın pazardaki başlangıç fiyatı'),
 ('arac_pazar_stok',      '50', 'Beyliğin pazarda tuttuğu alet stoğu')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- Kontrol kaydı: kaç ilan var
DO $$
DECLARE toplam INT;
BEGIN
  SELECT COUNT(*) INTO toplam FROM pazar WHERE satici='beylik' AND adet > 0;
  RAISE NOTICE 'schema_v12: pazardaki beylik ilanı sayısı: %', toplam;
END $$;
