-- BEYLİKLER ÇAĞI - Bildirimler: işlemler, beylik bildirileri ve admin duyuruları
-- Üç tür bildirim aynı tabloda tutulur:
--   islem  : oyuncunun kendi yaptığı işler (iş bitti, ürün eklendi, malzeme eksik)
--   beylik : beylik bildirileri (ilan açıldı, kasa değişti, saygınlık)
--   admin  : sistem/duyuru mesajları (herkese veya seçili beyliğe)

CREATE TABLE IF NOT EXISTS bildirimler (
  id         BIGSERIAL PRIMARY KEY,
  player_id  INT REFERENCES players(id) ON DELETE CASCADE,   -- null ise beylik geneli
  beylik_id  INT REFERENCES beyliks(id) ON DELETE CASCADE,
  tur        TEXT NOT NULL CHECK (tur IN ('islem','beylik','admin')),
  baslik     TEXT NOT NULL,
  mesaj      TEXT NOT NULL DEFAULT '',
  okundu     BOOLEAN NOT NULL DEFAULT FALSE,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bildirim_oyuncu ON bildirimler (player_id, okundu, at DESC);
CREATE INDEX IF NOT EXISTS idx_bildirim_beylik ON bildirimler (beylik_id, at DESC);

INSERT INTO game_config (key, value, note) VALUES
 ('bildirim_sayisi',   '30',  'Bildirim listesinde gösterilecek en fazla kayıt'),
 ('bildirim_islemler', 'true','Oyun içi işlemler bildirim olarak yazılsın'),
 ('bildirim_beylik',   'true','Beylik bildirileri yazılsın')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

DO $$
BEGIN
  RAISE NOTICE 'schema_v29: bildirimler hazır (islem, beylik, admin)';
END $$;
