-- BEYLİKLER ÇAĞI - Olta: balık tutmanın aracı; pazarda hazır bulunur
-- Önceki hatanın sebebi: balık tutmada arac_id boş kalıyordu ama sütun
-- zorunluydu. Artık balık için de bir araç var: olta. Balta ve kazma gibi
-- olta da pazardan alınır.

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('olta', 'Olta', '🎣', 'alet', 1)
ON CONFLICT (id) DO NOTHING;

-- Aracı zorunlu ama geçerli bir ürüne bağla (balık dahil her işin aracı var)
ALTER TABLE calismalar ALTER COLUMN arac_id SET NOT NULL;
ALTER TABLE calismalar DROP CONSTRAINT IF EXISTS calismalar_arac_id_fkey;
ALTER TABLE calismalar
  ADD CONSTRAINT calismalar_arac_id_fkey
  FOREIGN KEY (arac_id) REFERENCES items(id) ON DELETE CASCADE;

-- Katalogda olmayan eski araç değerlerini olta yap
UPDATE calismalar SET arac_id = 'olta'
 WHERE arac_id IS NULL
    OR arac_id NOT IN (SELECT id FROM items);

-- Pazarda başlangıç araçları: balta, kazma, olta — hepsi 10 akçe
-- [kaldirildi] INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 10, 20
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici = 'beylik' AND p.item_id = v.item_id
);

-- Beylik envanterine de araç koy (ilan verirken ödünç araç buradan çıkar)
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 5
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
ON CONFLICT (beylik_id, item_id) DO NOTHING;

INSERT INTO game_config (key, value, note) VALUES
 ('arac_baslangic_fiyat', '10', 'Pazarda balta, kazma ve oltanın başlangıç fiyatı'),
 ('balik_arac', '"olta"', 'Balık tutmanın aracı'),
 ('odun_arac', '"balta"', 'Odun kesmenin aracı'),
 ('maden_arac', '"kazma"', 'Maden çıkarmanın aracı')
ON CONFLICT (key) DO NOTHING;
