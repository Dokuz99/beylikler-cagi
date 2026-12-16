-- BEYLIKLER CAGI - Yolculuk sohbeti, haydutluk ve yagma kayitlari

-- 1) Yolda olanlarin sohbeti: güzergah bazli odalar
CREATE TABLE IF NOT EXISTS yol_sohbet (
  id         BIGSERIAL PRIMARY KEY,
  cikis_id   INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  hedef_id   INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  yazan      INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  mesaj      TEXT NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_yol_sohbet ON yol_sohbet (cikis_id, hedef_id, at DESC);

-- Güzergah çift yönlüdür: A->B ile B->A aynı odadır.
-- Karşılaştırmayı kolaylaştırmak için küçük-büyük sırasıyla saklanır.
ALTER TABLE yol_sohbet ADD COLUMN IF NOT EXISTS oda_a INT;
ALTER TABLE yol_sohbet ADD COLUMN IF NOT EXISTS oda_b INT;
UPDATE yol_sohbet SET oda_a = LEAST(cikis_id, hedef_id),
                      oda_b = GREATEST(cikis_id, hedef_id)
 WHERE oda_a IS NULL;
CREATE INDEX IF NOT EXISTS idx_yol_oda ON yol_sohbet (oda_a, oda_b, at DESC);

-- 2) Haydutluk: saldiri ve sonuc kaydi
CREATE TABLE IF NOT EXISTS haydutluk (
  id          BIGSERIAL PRIMARY KEY,
  haydut      INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  hedef       INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  basarili    BOOLEAN NOT NULL DEFAULT FALSE,
  akce        BIGINT NOT NULL DEFAULT 0,      -- alinan akce
  esyalar     JSONB NOT NULL DEFAULT '{}',    -- alinan urunler {item_id: adet}
  guc_haydut  INT NOT NULL DEFAULT 0,
  guc_hedef   INT NOT NULL DEFAULT 0,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (haydut <> hedef)
);
CREATE INDEX IF NOT EXISTS idx_haydutluk ON haydutluk (haydut, at DESC);

-- 3) Yagma ayarlari
INSERT INTO game_config (key, value, note) VALUES
 ('haydut_oran',        '33',  'Soyulandan alinan pay (yuzde)'),
 ('haydut_bekleme_dk',  '30',  'Ayni oyuncuya tekrar saldiri icin bekleme (dakika)'),
 ('haydut_sadece_yolda','true','Haydutluk yalnizca yolda yapilabilir')
ON CONFLICT (key) DO NOTHING;

-- Haydutluk bildirimleri: seyahat bitince gönderilmek üzere kuyruğa yazılır.
CREATE TABLE IF NOT EXISTS yol_bildirim_kuyruk (
  id         BIGSERIAL PRIMARY KEY,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  baslik     TEXT NOT NULL,
  mesaj      TEXT NOT NULL DEFAULT '',
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_yol_kuyruk ON yol_bildirim_kuyruk (player_id, id);

-- Sefer başına tek haydutluk: aynı seyahatte ikinci saldırı engellenir.
CREATE INDEX IF NOT EXISTS idx_haydutluk_sefer ON haydutluk (haydut);

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM information_schema.tables WHERE table_name = 'yol_sohbet';
  RAISE NOTICE 'schema_v62: yol sohbeti ve haydutluk hazir (sohbet=%)', n;
END $$;
