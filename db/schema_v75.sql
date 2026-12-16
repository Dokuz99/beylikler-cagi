-- BEYLİKLER ÇAĞI · schema_v75
-- HAN: oyuncuların buluştuğu sohbet yeri.
-- Sohbette "Kadıya şikâyet et" düğmesi çıkar; şikâyet hem kadıya
-- hem de ilgili beyliğin divanına raporlanır.

-- 1) Han sohbeti: mesajlar beylik bazlı tutulur
CREATE TABLE IF NOT EXISTS han_sohbet (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  mesaj      TEXT NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_han_sohbet
  ON han_sohbet (beylik_id, at DESC);

-- 2) Davaya kaynak bilgisi: hangi mesajdan şikâyet edildi
ALTER TABLE davalar ADD COLUMN IF NOT EXISTS mesaj_id BIGINT;
ALTER TABLE davalar ADD COLUMN IF NOT EXISTS kaynak TEXT NOT NULL DEFAULT 'form';

DO $$
DECLARE t INT; m INT;
BEGIN
  SELECT COUNT(*) INTO t FROM information_schema.tables
   WHERE table_name = 'han_sohbet';
  SELECT COUNT(*) INTO m FROM han_sohbet;
  RAISE NOTICE 'schema_v75: han_sohbet tablosu=%, mesaj=%', t, m;
END $$;
