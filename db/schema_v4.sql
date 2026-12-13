-- BEYLİKLER ÇAĞI - Beylikler arası ticaret ve kaynak ayrımı
-- Her beyliğin doğal kaynağı yalnızca kendisinde olur; diğer beyliğin
-- ürünü ancak pazar yoluyla elde edilir.

-- 1. Kaynakları beyliğe özel hale getir (yanlış eşleşmeler varsa temizle)
DELETE FROM kaynaklar k
WHERE k.beylik_id IN (
  SELECT b.id FROM beyliks b
   WHERE (k.tip='balik' AND b.kiyi=FALSE)
      OR (k.tip='orman' AND b.orman=FALSE)
);

-- 2. Doğru kaynakları ekle
INSERT INTO kaynaklar (beylik_id, tip, urun_id, verim)
SELECT b.id, v.tip, v.urun_id, v.verim
FROM beyliks b
JOIN (VALUES
  -- Karasu: deniz kıyısı (balık) + altın madeni
  ('Karasu Beyliği',  'balik', 'balik',  12),
  ('Karasu Beyliği',  'maden', 'altin',   8),
  -- Yeşilova: orman (kereste) + zümrüt madeni
  ('Yeşilova Beyliği','orman', 'kereste', 10),
  ('Yeşilova Beyliği','maden', 'zumrut',  6),
  -- Taşhisar: taş ocağı + gümüş madeni
  ('Taşhisar Beyliği','maden', 'tas',    14),
  ('Taşhisar Beyliği','maden', 'gumus',   9)
) AS v(beylik, tip, urun_id, verim) ON v.beylik = b.ad
ON CONFLICT (beylik_id, tip, urun_id) DO NOTHING;

-- 3. Her beyliğin üretebileceği madenleri ayarla (pazar/ilan kontrolü için)
INSERT INTO game_config (key, value, note) VALUES
 ('beylik_madenleri', '{
    "Karasu Beyliği":  ["altin"],
    "Yeşilova Beyliği":["zumrut"],
    "Taşhisar Beyliği":["tas","gumus"]
  }', 'Hangi beyliğin hangi madeni çıkarabildiği'),
 ('beylik_urunleri', '{
    "Karasu Beyliği":  ["balik","altin"],
    "Yeşilova Beyliği":["kereste","zumrut"],
    "Taşhisar Beyliği":["tas","gumus"]
  }', 'Beyliklerin kendi ürettiği ürünler; gerisi pazardan alınır'),
 ('pazar_ortak', 'true', 'Pazar tüm beyliklere açık mı (beylikler arası ticaret)'),
 ('balik_beylikte', '"Karasu Beyliği"',  'Balık tutulabilen tek beylik'),
 ('orman_beylikte', '"Yeşilova Beyliği"', 'Ağaç kesilebilen tek beylik')
ON CONFLICT (key) DO NOTHING;
