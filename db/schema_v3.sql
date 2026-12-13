-- BEYLİKLER ÇAĞI - Envanter, beylik işleri, ödünç araçlar ve pazar

-- Oyuncu envanteri (250 birim taşıma sınırı)
CREATE TABLE IF NOT EXISTS inventory (
  player_id INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  item_id   TEXT NOT NULL REFERENCES items(id),
  qty       NUMERIC(10,2) NOT NULL CHECK (qty > 0),
  PRIMARY KEY (player_id, item_id)
);

-- Beylik envanteri: beylik kasasındaki araçlar ve ürünler
CREATE TABLE IF NOT EXISTS beylik_envanter (
  beylik_id INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  item_id   TEXT NOT NULL REFERENCES items(id),
  qty       NUMERIC(10,2) NOT NULL CHECK (qty > 0),
  PRIMARY KEY (beylik_id, item_id)
);

-- Beyliğin açtığı iş ilanları (odun, maden)
CREATE TABLE IF NOT EXISTS ilanlar (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  tip        TEXT NOT NULL CHECK (tip IN ('odun','maden')),
  urun_id    TEXT NOT NULL REFERENCES items(id),   -- kereste ya da maden ürünü
  arac_id    TEXT NOT NULL REFERENCES items(id),   -- balta ya da kazma
  ucret      INT NOT NULL DEFAULT 0,               -- iş başına akçe
  kontenjan  INT NOT NULL DEFAULT 1,
  dolu       INT NOT NULL DEFAULT 0,
  aktif      BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Çalışma kayıtları: ödünç araç ve süre burada tutulur
CREATE TABLE IF NOT EXISTS calismalar (
  id         BIGSERIAL PRIMARY KEY,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  ilan_id    BIGINT REFERENCES ilanlar(id) ON DELETE SET NULL,
  tip        TEXT NOT NULL,
  urun_id    TEXT NOT NULL REFERENCES items(id),
  arac_id    TEXT NOT NULL REFERENCES items(id),
  ucret      INT NOT NULL DEFAULT 0,
  basladi    TIMESTAMPTZ NOT NULL DEFAULT now(),
  bitis      TIMESTAMPTZ NOT NULL,
  bitti      BOOLEAN NOT NULL DEFAULT FALSE,
  teslim     BOOLEAN NOT NULL DEFAULT FALSE
);

-- Pazar: beyliğin ve oyuncuların sattığı ürünler
CREATE TABLE IF NOT EXISTS pazar (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  satici     TEXT NOT NULL CHECK (satici IN ('beylik','oyuncu')),
  player_id  INT REFERENCES players(id) ON DELETE CASCADE,
  item_id    TEXT NOT NULL REFERENCES items(id),
  fiyat      INT NOT NULL CHECK (fiyat > 0),
  adet       INT NOT NULL CHECK (adet >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Araç ve yeni ürünler kataloğa
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('kazma',   'Kazma',    '⛏️', 'alet',    2),
 ('balta',   'Demir Balta','🪓','alet',   2)
ON CONFLICT (id) DO NOTHING;

-- Ayarlar
INSERT INTO game_config (key, value, note) VALUES
 ('envanter_limit',      '250',  'Oyuncunun taşıyabildiği toplam birim'),
 ('beylik_baslangic_akce','5000','Beylik kasasının başlangıç akçesi'),
 ('beylik_baslangic_arac','5',   'Beyliğe verilen başlangıç balta/kazma adedi'),
 ('odun_cikti',          '5',    'Bir odun çalışmasında çıkan kereste'),
 ('maden_cikti',         '2',    'Bir maden çalışmasında çıkan külçe'),
 ('balik_cikti',         '3',    'Bir balık çalışmasında çıkan balık'),
 ('is_sure_gun',         '1',    'Her işin sürdüğü iş günü')
ON CONFLICT (key) DO NOTHING;

-- Beyliklere başlangıç kasası, baltası ve kazması (bir kez)
UPDATE beyliks SET hazine = 5000 WHERE hazine = 0;

INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 5
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma')) AS v(item_id)
ON CONFLICT (beylik_id, item_id) DO NOTHING;
