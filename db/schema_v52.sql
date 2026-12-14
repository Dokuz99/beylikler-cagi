-- BEYLİKLER ÇAĞI - Savaş eşyaları: zırh, mızrak, kılıç, kalkan
-- Demirci: zırh, mızrak ucu, mızrak, kılıç
-- Marangoz: kalkan
-- Her savaş eşyasının saldırı ve savunma değeri savaş_silahlari tablosunda tutulur.
-- Savaş simülasyonu sonraki adımda bu değerleri okuyacak.

-- 1) Savaş eşyaları katalogda olsun
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('zirh',        'Zırh',        '🛡️', 'savas',  6),
 ('mizrak_ucu',  'Mızrak Ucu',  '🔻', 'parca',  1),
 ('mizrak',      'Mızrak',      '🔱', 'savas',  3),
 ('kilic',       'Kılıç',       '⚔️', 'savas',  3),
 ('kalkan',      'Kalkan',      '🛡️', 'savas',  4)
ON CONFLICT (id) DO NOTHING;

-- 2) Saldırı ve savunma değerleri
CREATE TABLE IF NOT EXISTS savas_silahlari (
  item_id    TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  saldiri    INT NOT NULL DEFAULT 0,   -- verilen hasar
  savunma    INT NOT NULL DEFAULT 0,   -- engellenen hasar
  tur        TEXT NOT NULL DEFAULT 'diger', -- 'saldiri' | 'savunma' | 'diger'
  aciklama   TEXT NOT NULL DEFAULT ''
);

INSERT INTO savas_silahlari (item_id, saldiri, savunma, tur, aciklama) VALUES
 ('kilic',   12,  2, 'saldiri', 'Yakın dövüş: yüksek hasar, az savunma'),
 ('mizrak',  10,  4, 'saldiri', 'Uzaktan/at üstü: dengeli, biraz savunma'),
 ('balta',    8,  1, 'saldiri', 'Ağır alet: orta hasar'),
 ('bicak',    4,  0, 'saldiri', 'Küçük alet: düşük hasar'),
 ('kazma',    5,  0, 'saldiri', 'Alet: düşük hasar'),
 ('zirh',     0, 14, 'savunma', 'Gövde zırhı: en yüksek savunma'),
 ('kalkan',   2, 10, 'savunma', 'Marangoz işi: güçlü savunma, az saldırı'),
 ('kaftan',   0,  3, 'savunma', 'Deri/kumaş: hafif koruma'),
 ('bot',      0,  1, 'savunma', 'Ayak koruması'),
 ('eldiven',  0,  1, 'savunma', 'El koruması')
ON CONFLICT (item_id) DO UPDATE
  SET saldiri = EXCLUDED.saldiri, savunma = EXCLUDED.savunma,
      tur = EXCLUDED.tur, aciklama = EXCLUDED.aciklama;

-- 3) Demirci tarifleri: zırh, mızrak ucu, mızrak, kılıç
DELETE FROM uretim_tarifleri WHERE meslek='demirci' AND urun_id IN
  ('zirh','mizrak_ucu','mizrak','kilic');

INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 ('demirci', 'zirh',       '{"demir": 5}',                          4, 80, 40),
 ('demirci', 'mizrak_ucu', '{"demir": 1}',                          1, 80, 40),
 ('demirci', 'kilic',      '{"demir": 4}',                          3, 80, 40),
 -- Mızrak: uç + sopa (sap marangozdan gelir)
 ('demirci', 'mizrak',     '{"mizrak_ucu": 1, "sopa": 1}',          1, 60, 30)
ON CONFLICT (meslek, urun_id) DO UPDATE
  SET malzeme = EXCLUDED.malzeme, sure_gun = EXCLUDED.sure_gun,
      gerek_guc = EXCLUDED.gerek_guc, gerek_zeka = EXCLUDED.gerek_zeka;

-- 4) Marangoz tarifi: kalkan
DELETE FROM uretim_tarifleri WHERE meslek='marangoz' AND urun_id='kalkan';
INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 ('marangoz', 'kalkan', '{"kereste": 3}', 3, 40, 60)
ON CONFLICT (meslek, urun_id) DO UPDATE
  SET malzeme = EXCLUDED.malzeme, sure_gun = EXCLUDED.sure_gun;

-- 5) Savaş ayarları: simülasyon sonraki adımda bu değerleri kullanacak
INSERT INTO game_config (key, value, note) VALUES
 ('savas_taban_hasar',     '10', 'Silahsız bir oyuncunun temel hasarı'),
 ('savas_guc_etkisi',      '0.04', 'Her 1 Güç puanının hasara katkısı'),
 ('savas_zeka_etkisi',     '0.02', 'Her 1 Zeka puanının savunmaya katkısı'),
 ('savas_asker_maas',      '5',  'Her askerin günlük maaşı (akçe)'),
 ('savas_kayip_orani',     '30', 'Yenilen tarafta askerlerin yüzde kaçı düşer')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

DO $$
DECLARE s INT; t INT;
BEGIN
  SELECT COUNT(*) INTO s FROM savas_silahlari;
  SELECT COUNT(*) INTO t FROM uretim_tarifleri WHERE urun_id IN ('zirh','mizrak','kilic','kalkan');
  RAISE NOTICE 'schema_v52: savaş eşyaları hazır — silah kaydı=%, tarif=%', s, t;
END $$;
