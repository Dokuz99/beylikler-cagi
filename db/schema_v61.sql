-- BEYLIKLER CAGI - Savas ilanlari
-- Sancakbeyi yalnizca kendi beyligi DISINDAKI beyliklere savas acabilir.
-- Ayni hedef beylige ayni anda yalnizca bir savas acilir.

CREATE TABLE IF NOT EXISTS savaslar (
  id          BIGSERIAL PRIMARY KEY,
  acan_id     INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  hedef_id    INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  durum       TEXT NOT NULL DEFAULT 'acik'
              CHECK (durum IN ('acik','bitti')),
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  bitis_at    TIMESTAMPTZ,
  CHECK (acan_id <> hedef_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_savas_acik
  ON savaslar (acan_id, hedef_id) WHERE durum = 'acik';
CREATE INDEX IF NOT EXISTS idx_savas_hedef ON savaslar (hedef_id, durum);

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM information_schema.tables WHERE table_name = 'savaslar';
  RAISE NOTICE 'schema_v61: savas ilanlari hazir (tablo=%)', n;
END $$;
