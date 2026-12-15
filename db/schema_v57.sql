-- BEYLİKLER ÇAĞI - Savaş katkısı: kılıç, mızrak, kalkan, zırh
-- Her savaş eşyasının saldırı ve savunma katkısı savas_silahlari tablosunda
-- tutulur. Savaş simülasyonu bu değerleri okuyacak; admin panelinden
-- değiştirilebilir.

CREATE TABLE IF NOT EXISTS savas_silahlari (
  item_id    TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  saldiri    INT NOT NULL DEFAULT 0,   -- saldırıya katkı (hasar)
  savunma    INT NOT NULL DEFAULT 0,   -- savunmaya katkı (engellenen hasar)
  tur        TEXT NOT NULL DEFAULT 'diger',
  aciklama   TEXT NOT NULL DEFAULT '',
  guncellendi TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Güncelleme sütunu (eski tabloda yoksa)
ALTER TABLE savas_silahlari ADD COLUMN IF NOT EXISTS guncellendi TIMESTAMPTZ NOT NULL DEFAULT now();

-- Ana dört eşyanın değerleri
INSERT INTO savas_silahlari (item_id, saldiri, savunma, tur, aciklama) VALUES
 ('kilic',   12,  2, 'saldiri', 'Yakın dövüş: yüksek saldırı, az savunma'),
 ('mizrak',  10,  4, 'saldiri', 'Uzaktan/at üstü: dengeli saldırı ve savunma'),
 ('zirh',     0, 14, 'savunma', 'Gövde zırhı: en yüksek savunma'),
 ('kalkan',   2, 10, 'savunma', 'Elle tutulan: güçlü savunma, az saldırı')
ON CONFLICT (item_id) DO UPDATE
  SET saldiri = EXCLUDED.saldiri, savunma = EXCLUDED.savunma,
      tur = EXCLUDED.tur, aciklama = EXCLUDED.aciklama,
      guncellendi = now();

-- Savaşta kullanılan diğer eşyalar
INSERT INTO savas_silahlari (item_id, saldiri, savunma, tur, aciklama) VALUES
 ('balta',   8,  1, 'saldiri', 'Ağır alet: orta saldırı'),
 ('bicak',   4,  0, 'saldiri', 'Küçük alet: düşük saldırı'),
 ('kazma',   5,  0, 'saldiri', 'Alet: düşük saldırı'),
 ('kaftan',  0,  3, 'savunma', 'Deri/kumaş: hafif koruma'),
 ('bot',     0,  1, 'savunma', 'Ayak koruması'),
 ('eldiven', 0,  1, 'savunma', 'El koruması')
ON CONFLICT (item_id) DO NOTHING;

-- Simülasyon ayarları
INSERT INTO game_config (key, value, note) VALUES
 ('savas_taban_hasar',  '10',   'Silahsız temel hasar'),
 ('savas_guc_etkisi',   '0.04', 'Her 1 Güç puanının hasara katkısı'),
 ('savas_zeka_etkisi',  '0.02', 'Her 1 Zeka puanının savunmaya katkısı'),
 ('savas_asker_maas',   '5',    'Her askerin günlük maaşı (akçe)'),
 ('savas_kayip_orani',  '30',   'Yenilen tarafta düşen asker yüzdesi')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM savas_silahlari;
  RAISE NOTICE 'schema_v57: savaş katkısı hazır — eşya=%', n;
END $$;
