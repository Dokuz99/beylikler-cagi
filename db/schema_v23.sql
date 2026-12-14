-- BEYLİKLER ÇAĞI - Tarla, ağıl, hayvanlar ve beylik merkezi
-- Tarla: buğday ve mısır. Ekme 1 gün, olgunlaşma 5-6 gün, biçme 1 gün.
-- Ağıl: tavuk, koyun, inek, dana. Hayvanlar beylikten satın alınır.
-- Tarla ve ağıl da beylikten alınır; fiyatı beylik belirler.

-- --- TARLALAR ---
CREATE TABLE IF NOT EXISTS tarlalar (
  id         SERIAL PRIMARY KEY,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  beylik_id  INT NOT NULL REFERENCES beyliks(id),
  verim      NUMERIC(3,2) NOT NULL DEFAULT 0.60,
  urun       TEXT,                                  -- 'bugday' | 'misir'
  asama      TEXT NOT NULL DEFAULT 'bos'
             CHECK (asama IN ('bos','ekili','olgun','toplandi')),
  ekim       TIMESTAMPTZ,
  olgun_beklenen TIMESTAMPTZ,
  hasat_beklenen TIMESTAMPTZ,
  kuruldu    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_tarlalar_player ON tarlalar (player_id);

-- --- AĞILLAR ---
CREATE TABLE IF NOT EXISTS agillar (
  id         SERIAL PRIMARY KEY,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  beylik_id  INT NOT NULL REFERENCES beyliks(id),
  kuruldu    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS hayvanlar (
  id          BIGSERIAL PRIMARY KEY,
  agil_id     INT NOT NULL REFERENCES agillar(id) ON DELETE CASCADE,
  tur         TEXT NOT NULL CHECK (tur IN ('tavuk','koyun','inek','dana')),
  urun_gunu   DATE,
  kesildi     BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX IF NOT EXISTS idx_hayvanlar_agil ON hayvanlar (agil_id, tur);

-- --- ÜRÜNLER ---
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('bugday',   'Buğday',   '🌾', 'yiyecek',  1),
 ('misir',    'Mısır',    '🌽', 'yiyecek',  1),
 ('yumurta',  'Yumurta',  '🥚', 'yiyecek',  1),
 ('sut',      'Süt',      '🥛', 'yiyecek',  1),
 ('yun',      'Yün',      '🧶', 'hammadde', 1),
 ('deri',     'Deri',     '🟫', 'hammadde', 2),
 ('et',       'Et',       '🥩', 'yiyecek',  2),
 ('tavuk',    'Tavuk',    '🐔', 'hayvan',   3),
 ('koyun',    'Koyun',    '🐑', 'hayvan',  10),
 ('inek',     'İnek',     '🐄', 'hayvan',  20),
 ('dana',     'Dana',     '🐂', 'hayvan',  20)
ON CONFLICT (id) DO NOTHING;

-- Yemek etkileri (karın ve özellik)
INSERT INTO yemek_etkileri (item_id, karin, guc, zeka, karizma) VALUES
 ('bugday', 1, 0, 0, 0),
 ('misir',  1, 0, 0, 0),
 ('yumurta',1, 0, 0, 0),
 ('sut',    1, 0, 0, 0),
 ('et',     2, 2, 0, 0)
ON CONFLICT (item_id) DO UPDATE
  SET karin = EXCLUDED.karin, guc = EXCLUDED.guc,
      zeka = EXCLUDED.zeka, karizma = EXCLUDED.karizma;

-- --- AYARLAR ---
INSERT INTO game_config (key, value, note) VALUES
 ('tarla_limit',          '2',  'Bir oyuncunun alabileceği en fazla tarla'),
 ('agil_limit',           '1',  'Bir oyuncunun alabileceği en fazla ağıl'),
 ('ekme_gun',             '1',  'Ekim süresi (iş günü)'),
 ('misir_olgun_gun',      '5',  'Mısırın olgunlaşma süresi (iş günü)'),
 ('bugday_olgun_gun',     '6',  'Buğdayın olgunlaşma süresi (iş günü)'),
 ('bicme_gun',            '1',  'Biçme/toplama süresi (iş günü)'),
 ('verim_bugday',         '[6,10]', 'Buğday hasat aralığı'),
 ('verim_misir',          '[10,20]','Mısır hasat aralığı'),
 ('tavuk_kapasite',       '6',  'Ağılda beslenebilecek tavuk'),
 ('koyun_kapasite',       '4',  'Ağılda beslenebilecek koyun'),
 ('inek_kapasite',        '4',  'Ağılda beslenebilecek inek'),
 ('dana_kapasite',        '4',  'Ağılda beslenebilecek dana'),
 ('tavuk_yumurta_gun',    '1',  'Tavuğun kaç günde bir yumurta verdiği'),
 ('koyun_sut_gun',        '1',  'Koyunun kaç günde bir süt verdiği'),
 ('koyun_yun_gun',        '3',  'Koyunun kaç günde bir yün verdiği'),
 ('inek_sut_gun',         '1',  'İneğin kaç günde bir süt verdiği'),
 ('koyun_kesim_deri',     '[1,2]', 'Koyun kesilince çıkan deri'),
 ('inek_kesim_et',        '1',  'İnek kesilince çıkan et (kg)'),
 ('inek_kesim_deri',      '[1,2]', 'İnek kesilince çıkan deri'),
 ('dana_kesim_et',        '[1,3]', 'Dana kesilince çıkan et (kg)'),
 ('dana_kesim_deri',      '[1,3]', 'Dana kesilince çıkan deri')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- Beyliğin belirlediği fiyatlar (tarla, ağıl, hayvanlar)
ALTER TABLE beyliks ADD COLUMN IF NOT EXISTS tarla_fiyat INT NOT NULL DEFAULT 200;
ALTER TABLE beyliks ADD COLUMN IF NOT EXISTS agil_fiyat  INT NOT NULL DEFAULT 500;
ALTER TABLE beyliks ADD COLUMN IF NOT EXISTS fiyatlar JSONB NOT NULL DEFAULT '{
  "tavuk": 30, "koyun": 120, "inek": 300, "dana": 250,
  "bugday": 1, "misir": 1
}'::jsonb;

-- Pazara buğday ve mısır tohumu: 1 akçe, 1 adet (her beyliğe)
-- [kaldirildi] INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 1, 1
FROM beyliks b
CROSS JOIN (VALUES ('bugday'), ('misir')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici='beylik' AND p.item_id = v.item_id
);

DO $$
DECLARE b INT; t INT;
BEGIN
  SELECT COUNT(*) INTO b FROM beyliks;
  SELECT COUNT(*) INTO t FROM tarlalar;
  RAISE NOTICE 'schema_v23: tarla, ağıl ve beylik merkezi hazır (beylik=%, tarla=%)', b, t;
END $$;
