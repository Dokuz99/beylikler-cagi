-- BEYLİKLER ÇAĞI - Başlangıç verisi: üç beylik, doğa yapısı, ürünler

INSERT INTO beyliks (ad, aciklama, kiyi, orman, renk, konum_x, konum_y) VALUES
 ('Karasu Beyliği',
  'Deniz kıyısında kurulmuş liman beyliği. Balıkçılık ve altın madeni ile geçinir.',
  TRUE,  FALSE, '#3d6fa8', 18, 62),
 ('Yeşilova Beyliği',
  'Geniş ormanlarla kaplı dağ beyliği. Kereste ve zümrüt ile ünlüdür.',
  FALSE, TRUE,  '#6b8f4e', 50, 45),
 ('Taşhisar Beyliği',
  'Kayalık ve sert topraklı sınır beyliği. Taş ve gümüş ocakları vardır.',
  FALSE, FALSE, '#8a6d3b', 80, 70)
ON CONFLICT (ad) DO NOTHING;

-- Doğa kaynakları
INSERT INTO kaynaklar (beylik_id, tip, urun_id, verim)
SELECT b.id, v.tip, v.urun_id, v.verim
FROM beyliks b
JOIN (VALUES
  -- Karasu: deniz kıyısı + altın madeni
  ('Karasu Beyliği',  'balik', 'balik',  12),
  ('Karasu Beyliği',  'maden', 'altin',   8),
  -- Yeşilova: orman + zümrüt madeni
  ('Yeşilova Beyliği','orman', 'kereste', 10),
  ('Yeşilova Beyliği','maden', 'zumrut',  6),
  -- Taşhisar: taş ocağı + gümüş madeni
  ('Taşhisar Beyliği','maden', 'tas',    14),
  ('Taşhisar Beyliği','maden', 'gumus',   9)
) AS v(beylik, tip, urun_id, verim) ON v.beylik = b.ad
ON CONFLICT (beylik_id, tip, urun_id) DO NOTHING;

-- Ürün kataloğu: doğa kaynakları ve demircinin ürettiği demir balta
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balik',   'Balık',        '🐟', 'yiyecek',  2),
 ('altin',   'Altın',        '🟡', 'maden',    3),
 ('kereste', 'Kereste',      '🪵', 'hammadde', 3),
 ('zumrut',  'Zümrüt',       '💚', 'maden',    3),
 ('tas',     'Taş',          '🪨', 'hammadde', 4),
 ('gumus',   'Gümüş',        '⚪', 'maden',    3),
 ('demir',   'Demir',        '⛓️', 'maden',    3),
 ('balta',   'Demir Balta',  '🪓', 'alet',     2)
ON CONFLICT (id) DO NOTHING;

-- Oyun ayarları
INSERT INTO game_config (key, value, note) VALUES
 ('oyun_adi',           '"Beylikler Çağı"',            'Oyunun adı'),
 ('beylik_sayisi',      '3',                            'Başlangıçtaki beylik sayısı'),
 ('is_gunu_saat',       '1',                            'Bir iş günü kaç gerçek saat'),
 ('sayginlik_baslangic','100',                          'Beyliklerin başlangıç saygınlığı'),
 ('balik_verim',        '12',                           'Karasu: günlük balık kapasitesi'),
 ('agac_verim',         '10',                           'Yeşilova: günlük kereste kapasitesi'),
 ('maden_verim',        '{ "altin": 8, "zumrut": 6, "tas": 14, "gumus": 9 }',
                                                        'Madenlerin günlük üretimi'),
 ('balta_uretimi',      '{"demir":2,"kereste":1}',      'Demirci bir balta için gereken malzeme'),
 ('balta_sure',         '1',                            'Balta üretimi kaç iş günü sürer'),
 ('agac_kesme_sure',    '1',                            'Bir ağaç kesme kaç iş günü sürer')
ON CONFLICT (key) DO NOTHING;
