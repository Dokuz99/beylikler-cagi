-- BEYLIKLER CAGI - Onay yazismasi (sohbet)
-- Gorevlinin onerisi beyle arasinda yazismali ilerler:
-- gorevli notunu yazar, bey sebebini yazip onaylar ya da reddeder.
-- Her iki taraf da ayni konusmayi gorur.

-- Onay kaydina yazisma ozeti icin alanlar
ALTER TABLE beylik_onay ADD COLUMN IF NOT EXISTS karar_notu TEXT NOT NULL DEFAULT '';
ALTER TABLE beylik_onay ADD COLUMN IF NOT EXISTS karar_veren INT REFERENCES players(id) ON DELETE SET NULL;

-- Yazisma: her onay kaydinin altinda mesajlar
CREATE TABLE IF NOT EXISTS beylik_onay_mesaj (
  id        BIGSERIAL PRIMARY KEY,
  onay_id   INT NOT NULL REFERENCES beylik_onay(id) ON DELETE CASCADE,
  yazan     INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  taraf     TEXT NOT NULL CHECK (taraf IN ('gorevli','bey')),
  mesaj     TEXT NOT NULL,
  at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_onay_mesaj ON beylik_onay_mesaj (onay_id, at);

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM information_schema.tables
   WHERE table_name = 'beylik_onay_mesaj';
  RAISE NOTICE 'schema_v60: onay yazismasi hazir (tablo=%)', n;
END $$;
