-- BEYLİKLER ÇAĞI - Karakter: karın, yemek etkileri, 200 birimlik envanter
-- Karın 3 birim dolunca oyuncu toktur. Yemekler hem karın doldurur hem
-- özellik verir. Karın dolmadan gün geçerse rastgele iki özellikten 2 puan düşer.
-- Özellikler sıfırdan başlar (senin isteğin).

-- Yemek özellikleri: karın, Güç, Zeka, Karizma
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('ekmek', 'Ekmek', '🍞', 'yiyecek', 1),
 ('balik', 'Balık', '🐟', 'yiyecek', 2),
 ('et',    'Et',    '🥩', 'yiyecek', 2),
 ('misir', 'Mısır', '🌽', 'yiyecek', 1),
 ('sebze', 'Sebze', '🥬', 'yiyecek', 1),
 ('sut',   'Süt',   '🥛', 'yiyecek', 1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS yemek_etkileri (
  item_id  TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  karin    INT NOT NULL DEFAULT 0,   -- kaç birim karın doyurur (3 = tam doyar)
  guc      INT NOT NULL DEFAULT 0,
  zeka     INT NOT NULL DEFAULT 0,
  karizma  INT NOT NULL DEFAULT 0
);

INSERT INTO yemek_etkileri (item_id, karin, guc, zeka, karizma) VALUES
 ('et',    2, 2, 0, 0),
 ('balik', 2, 0, 2, 0),
 ('sebze', 1, 0, 1, 0),
 ('ekmek', 1, 0, 0, 0),
 ('misir', 1, 0, 0, 0),
 ('sut',   1, 0, 0, 0)
ON CONFLICT (item_id) DO UPDATE
  SET karin = EXCLUDED.karin, guc = EXCLUDED.guc,
      zeka = EXCLUDED.zeka, karizma = EXCLUDED.karizma;

-- Oyuncu tablosu: karın, açlık günü ve özelliklerin sıfırdan başlaması
ALTER TABLE players ADD COLUMN IF NOT EXISTS karin INT NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN IF NOT EXISTS aclik_gunu INT NOT NULL DEFAULT 0;
ALTER TABLE players ALTER COLUMN guc SET DEFAULT 0;
ALTER TABLE players ALTER COLUMN zeka SET DEFAULT 0;
ALTER TABLE players ALTER COLUMN karizma SET DEFAULT 0;

-- Mevcut oyuncuların özelliklerini sıfıra çek (senin isteğin)
UPDATE players SET guc = 0, zeka = 0, karizma = 0;

-- Ayarlar: envanter 200 birim, karın sınırı 3, günlük açlık cezası 2
INSERT INTO game_config (key, value, note) VALUES
 ('envanter_limit',     '200', 'Oyuncunun taşıyabildiği toplam birim'),
 ('karin_limiti',       '3',   'Karın kaç birimde doyar'),
 ('aclik_ceza',         '2',   'Karnı doymayan günde kaybedilen özellik puanı'),
 ('aclik_kac_ozellik',  '2',   'Kaç özellikten düşeceği (rastgele seçilir)'),
 ('ozellik_ust_sinir',  '250', 'Özelliklerin üst sınırı')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- Karın bugün 3'ten büyük kalmışsa düzelt
UPDATE players SET karin = 3 WHERE karin > 3;

DO $$
DECLARE oyuncu INT; yemek INT;
BEGIN
  SELECT COUNT(*) INTO oyuncu FROM players;
  SELECT COUNT(*) INTO yemek FROM yemek_etkileri;
  RAISE NOTICE 'schema_v19: oyuncu=%, yemek çeşidi=%', oyuncu, yemek;
END $$;
