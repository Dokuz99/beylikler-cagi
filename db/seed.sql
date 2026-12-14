-- BEYLİKLER ÇAĞI - Başlangıç verisi: üç beylik, doğa yapısı, ürünler, aletler
-- Bu dosya sunucu ilk açılışta çalıştırılır; sonraki açılışlarda da
-- eksik kalan satırları tamamlar (hepsi "varsa dokunma" mantığındadır).

-- --- ÜÇ BEYLİK ---------------------------------------------------------------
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

-- --- ÜRÜN KATALOĞU -----------------------------------------------------------
-- Doğa kaynakları, madenler ve aletler
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balik',   'Balık',        '🐟', 'yiyecek',  2),
 ('altin',   'Altın',        '🟡', 'maden',    3),
 ('kereste', 'Kereste',      '🪵', 'hammadde', 3),
 ('zumrut',  'Zümrüt',       '🟩', 'maden',    3),
 ('tas',     'Taş',          '🪨', 'hammadde', 4),
 ('gumus',   'Gümüş',        '⚪', 'maden',    3),
 ('demir',   'Demir',        '⛓️', 'maden',    3),
 ('balta',   'Demir Balta',  '🪓', 'alet',     2),
 ('kazma',   'Kazma',        '⛏️', 'alet',     2),
 ('olta',    'Olta',         '🎣', 'alet',     1)
ON CONFLICT (id) DO NOTHING;

-- --- DOĞA YAPISI: her beyliğin kendi kaynağı --------------------------------
-- Karasu: deniz kıyısı (balık) + altın madeni
-- Yeşilova: orman (kereste) + zümrüt madeni
-- Taşhisar: taş ocağı + gümüş madeni
INSERT INTO kaynaklar (beylik_id, tip, urun_id, verim)
SELECT b.id, v.tip, v.urun_id, v.verim
FROM beyliks b
JOIN (VALUES
  ('Karasu Beyliği',  'balik', 'balik',  12),
  ('Karasu Beyliği',  'maden', 'altin',   8),
  ('Yeşilova Beyliği','orman', 'kereste', 10),
  ('Yeşilova Beyliği','maden', 'zumrut',  6),
  ('Taşhisar Beyliği','maden', 'tas',    14),
  ('Taşhisar Beyliği','maden', 'gumus',   9)
) AS v(beylik, tip, urun_id, verim) ON v.beylik = b.ad
ON CONFLICT (beylik_id, tip, urun_id) DO NOTHING;

-- --- OYUN AYARLARI -----------------------------------------------------------
INSERT INTO game_config (key, value, note) VALUES
 ('oyun_adi',            '"Beylikler Çağı"',  'Oyunun adı'),
 ('beylik_sayisi',       '3',                 'Başlangıçtaki beylik sayısı'),
 ('is_gunu_saat',        '1',                 'Bir iş günü kaç gerçek saat'),
 ('is_sure_gun',         '1',                 'Her işin sürdüğü iş günü'),
 ('sayginlik_baslangic', '100',               'Beyliklerin başlangıç saygınlığı'),
 ('balik_verim',         '12',                'Karasu: günlük balık kapasitesi'),
 ('agac_verim',          '10',                'Yeşilova: günlük kereste kapasitesi'),
 ('maden_verim',         '{ "altin": 8, "zumrut": 6, "tas": 14, "gumus": 9 }',
                                              'Madenlerin günlük üretimi'),
 ('balik_cikti',         '3',                 'Bir balık çalışmasında çıkan balık'),
 ('odun_cikti',          '5',                 'Bir odun çalışmasında çıkan kereste'),
 ('maden_cikti',         '2',                 'Bir maden çalışmasında çıkan külçe'),
 ('balik_arac',          '"olta"',            'Balık tutmanın aracı'),
 ('odun_arac',           '"balta"',           'Odun kesmenin aracı'),
 ('maden_arac',          '"kazma"',           'Maden çıkarmanın aracı'),
 ('arac_baslangic_fiyat','10',                'Pazarda balta, kazma, oltanın fiyatı'),
 ('envanter_limit',      '250',               'Oyuncunun taşıyabildiği toplam birim'),
 ('beylik_baslangic_akce','5000',             'Beylik kasasının başlangıç akçesi'),
 ('seyahat_sure_saat',   '1',                 'Bir beyliğe gitmek kaç saat sürer'),
 ('seyahat_ucret',       '0',                 'Seyahat ücreti (0 = bedava)'),
 ('han_ucret',           '2',                 'Kendi konutu olmayan beyliğe girişte han ücreti (akçe)')
ON CONFLICT (key) DO NOTHING;

-- --- BEYLİK KASASI VE ARAÇLARI ----------------------------------------------
-- Beyliklerin kasasında 5000 akçe (henüz hiç harcanmamışsa)
UPDATE beyliks SET hazine = 5000 WHERE hazine = 0;

-- Her beyliğin envanterinde balta, kazma ve olta (ilan verirken ödünç araç)
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 10
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
ON CONFLICT (beylik_id, item_id) DO NOTHING;

-- --- PAZARDA BAŞLANGIÇ ALETLERİ ---------------------------------------------
-- Balta, kazma ve olta her beyliğin pazarında 10 akçeden satışta
INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 10, 50
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici = 'beylik' AND p.item_id = v.item_id
);

-- --- PAZARDA BAŞLANGIÇ ÜRÜNLERİ ---------------------------------------------
-- Beyliğin kendi ürünlerinden bir miktar (ticaret yolu açılana kadar
-- her beyliğin pazarında kendi malı görünür)
INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT k.beylik_id, 'beylik', k.urun_id, 15, 20
FROM kaynaklar k
WHERE k.tip IN ('balik','orman','maden')
  AND NOT EXISTS (
    SELECT 1 FROM pazar p
     WHERE p.beylik_id = k.beylik_id AND p.satici='beylik' AND p.item_id = k.urun_id
  );
