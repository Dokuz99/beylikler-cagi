-- BEYLİKLER ÇAĞI - Marangoz ve Fırıncı meslekleri
-- Marangoz: keresteden sopa, sepet, kayık ve kürek üretir.
-- Fırıncı: buğdaydan ekmek yapar (5 ekmek = 3 buğday + 1 odun).
-- Sopa demirciden alınır, marangoza geçer.

-- 1) Yeni mesleklerin şartları ve ücretleri
INSERT INTO game_config (key, value, note) VALUES
 ('meslek_marangoz_guc',    '40',   'Marangoz için Güç'),
 ('meslek_marangoz_zeka',   '60',   'Marangoz için Zeka'),
 ('meslek_marangoz_ucret',  '1000', 'Marangoz ücreti'),
 ('meslek_firinci_guc',     '30',   'Fırıncı için Güç'),
 ('meslek_firinci_zeka',    '40',   'Fırıncı için Zeka'),
 ('meslek_firinci_ucret',   '800',  'Fırıncı ücreti')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

-- 2) Yeni ürünler: sepet, kayık, kürek (sopa ve ekmek zaten var)
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('sopa',   'Sopa',   '🪵', 'parca',  1),
 ('sepet',  'Sepet',  '🧺', 'esya',   2),
 ('kayik',  'Kayık',  '🛶', 'esya',  20),
 ('kurek',  'Kürek',  '🛶', 'alet',   3)
ON CONFLICT (id) DO NOTHING;

UPDATE items SET ad = 'Kürek', simge = '🥄' WHERE id = 'kurek';
UPDATE items SET simge = '🛶' WHERE id = 'kayik';
UPDATE items SET simge = '🧺' WHERE id = 'sepet';
UPDATE items SET simge = '🪵' WHERE id = 'sopa';

-- 3) Sopa demirciden çıkarılır
DELETE FROM uretim_tarifleri WHERE meslek = 'demirci' AND urun_id = 'sopa';

-- 4) Marangoz tarifleri: hepsi keresteden
DELETE FROM uretim_tarifleri WHERE meslek = 'marangoz';
INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 ('marangoz', 'sopa',  '{"kereste": 1}', 1, 40, 60),
 ('marangoz', 'sepet', '{"kereste": 1}', 1, 40, 60),
 ('marangoz', 'kurek', '{"kereste": 2}', 2, 40, 60),
 ('marangoz', 'kayik', '{"kereste": 6}', 5, 40, 60);

-- 5) Fırıncı tarifi: 5 ekmek = 3 buğday + 1 odun
DELETE FROM uretim_tarifleri WHERE meslek = 'firinci';
INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 ('firinci', 'ekmek', '{"bugday": 3, "odun": 1}', 1, 30, 40);

DO $$
DECLARE m INT; f INT; s INT;
BEGIN
  SELECT COUNT(*) INTO m FROM uretim_tarifleri WHERE meslek='marangoz';
  SELECT COUNT(*) INTO f FROM uretim_tarifleri WHERE meslek='firinci';
  SELECT COUNT(*) INTO s FROM uretim_tarifleri WHERE meslek='demirci' AND urun_id='sopa';
  RAISE NOTICE 'schema_v51: marangoz=%, fırıncı=%, demircide sopa=%', m, f, s;
END $$;
