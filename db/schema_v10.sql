-- BEYLİKLER ÇAĞI - Pazara başlangıç aletleri: balta, kazma, olta
-- Her beyliğin pazarında satıcı olarak beylik görünür; fiyat 10 akçe.
-- Böylece oyuncu oyunun başında alet satın alıp iş yapabilir.

-- Aletler katalogda yoksa ekle
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balta', 'Demir Balta', '🪓', 'alet', 2),
 ('kazma', 'Kazma',       '⛏️', 'alet', 2),
 ('olta',  'Olta',        '🎣', 'alet', 1)
ON CONFLICT (id) DO NOTHING;

-- Her beyliğin pazarına alet koy (yoksa ekle, varsa adedi ve fiyatı koru)
-- [kaldirildi] INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 10, 50
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici = 'beylik' AND p.item_id = v.item_id
);

-- Tükenmiş alet ilanlarını yeniden doldur (pazar aletleri her zaman bulunsun)
-- [kaldirildi] UPDATE pazar SET adet = GREATEST(adet, 50)
 WHERE satici = 'beylik' AND item_id IN ('balta', 'kazma', 'olta');

-- Beylik envanterine de alet koy: ilan verirken ödünç araç buradan çıkar
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 10
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
ON CONFLICT (beylik_id, item_id) DO NOTHING;

INSERT INTO game_config (key, value, note) VALUES
 ('arac_baslangic_fiyat', '10', 'Balta, kazma ve oltanın pazardaki başlangıç fiyatı'),
 ('arac_pazar_stok',      '50', 'Beyliğin pazarda tuttuğu alet stoğu')
ON CONFLICT (key) DO NOTHING;
