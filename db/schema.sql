-- BEYLİKLER ÇAĞI - Çekirdek: beylikler ve doğa yapısı
-- Bu dosya oyunun temelidir: üç beylik, her birinin doğal kaynakları.

CREATE TABLE IF NOT EXISTS beyliks (
  id            SERIAL PRIMARY KEY,
  ad            TEXT UNIQUE NOT NULL,
  aciklama      TEXT NOT NULL DEFAULT '',
  kiyi          BOOLEAN NOT NULL DEFAULT FALSE,   -- deniz kıyısı var mı
  orman         BOOLEAN NOT NULL DEFAULT FALSE,   -- ağaç kesilebilir mi
  sayginlik     NUMERIC(5,2) NOT NULL DEFAULT 100 CHECK (sayginlik BETWEEN 0 AND 200),
  hazine        BIGINT NOT NULL DEFAULT 0 CHECK (hazine >= 0),
  renk          TEXT NOT NULL DEFAULT '#4a3722',  -- haritada kullanılır
  konum_x       INT NOT NULL DEFAULT 50,
  konum_y       INT NOT NULL DEFAULT 50
);

-- Doğal kaynak alanları: madenler, ormanlar, balık alanları
CREATE TABLE IF NOT EXISTS kaynaklar (
  id          SERIAL PRIMARY KEY,
  beylik_id   INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  tip         TEXT NOT NULL CHECK (tip IN ('maden','orman','balik')),
  urun_id     TEXT NOT NULL,          -- çıkan ürünün kimliği ('altin', 'kereste', 'balik')
  verim       INT NOT NULL DEFAULT 10, -- günlük üretim kapasitesi
  tukendi     BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (beylik_id, tip, urun_id)
);

-- Ürün kataloğu (bu adımda yalnızca doğa kaynaklı olanlar)
CREATE TABLE IF NOT EXISTS items (
  id        TEXT PRIMARY KEY,
  ad        TEXT NOT NULL,
  simge     TEXT NOT NULL,
  kategori  TEXT NOT NULL,
  agirlik   NUMERIC(5,2) NOT NULL DEFAULT 0
);

-- Oyun ayarları: bütün sayılar tek yerde, oyunu yeniden yazmadan değiştirilebilir
CREATE TABLE IF NOT EXISTS game_config (
  key   TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  note  TEXT
);

CREATE INDEX IF NOT EXISTS idx_kaynaklar_beylik ON kaynaklar (beylik_id, tip);
