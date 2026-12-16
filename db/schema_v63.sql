-- BEYLIKLER CAGI - schema_v59'daki JSON hatasinin duzeltilmis hali
-- schema_v59 daha once "uygulandi" diye kaydedilmis olabilir; bu yuzden
-- duzeltilmis surum AYRI bir dosya adiyla gelir ve boylece yeniden calisir.

-- 1) Divan gorevleri tablosu (yoksa kur, varsa dokunma)
CREATE TABLE IF NOT EXISTS offices (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  gorev      TEXT NOT NULL,
  aktif      BOOLEAN NOT NULL DEFAULT TRUE,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_offices_beylik ON offices (beylik_id, aktif);

-- 2) Eksik sutunlar
ALTER TABLE offices ADD COLUMN IF NOT EXISTS veren_id INT REFERENCES players(id) ON DELETE SET NULL;
ALTER TABLE offices ADD COLUMN IF NOT EXISTS kaynak TEXT NOT NULL DEFAULT 'secim';

-- 3) Ayni beylikte ayni gorev tek kiside
CREATE UNIQUE INDEX IF NOT EXISTS idx_offices_gorev_tek
  ON offices (beylik_id, gorev) WHERE aktif = TRUE;

-- 4) Gorev yetkileri
CREATE TABLE IF NOT EXISTS gorev_yetkileri (
  gorev      TEXT NOT NULL,
  islem      TEXT NOT NULL,
  aciklama   TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (gorev, islem)
);
INSERT INTO gorev_yetkileri (gorev, islem, aciklama) VALUES
 ('defterdar',  'vergi',    'Vergi oranini onerir'),
 ('defterdar',  'fiyat',    'Fiyatlari onerir'),
 ('defterdar',  'envanter', 'Beylik envanterinden satis onerir'),
 ('sancakbeyi', 'savas',    'Savas islerini yurutur'),
 ('sancakbeyi', 'nobet',    'Nobetci ilani verir'),
 ('kadi',       'hukuk',    'Hukuk islerine bakar'),
 ('beylerbeyi', 'ilan',     'Beylik adina ilan onerir')
ON CONFLICT (gorev, islem) DO UPDATE SET aciklama = EXCLUDED.aciklama;
DELETE FROM gorev_yetkileri WHERE gorev = 'bey';

-- 5) beylik_onay: varsa DOKUNMA. Yoksa kur.
-- Eski surum burada tur uyusmazligina takiliyordu; o yuzden
-- sutun tipi verilmez, yalnizca tablo yoksa kurulur.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.tables
                  WHERE table_name = 'beylik_onay') THEN
    CREATE TABLE beylik_onay (
      id          BIGSERIAL PRIMARY KEY,
      beylik_id   INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
      islem       TEXT NOT NULL,
      veri        JSONB NOT NULL DEFAULT '{}'::jsonb,
      isteyen     INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      durum       TEXT NOT NULL DEFAULT 'bekliyor',
      at          TIMESTAMPTZ NOT NULL DEFAULT now(),
      karar_at    TIMESTAMPTZ
    );
  END IF;
END $$;

-- Sutunlar eksikse ekle (varsa hicbir sey olmaz)
ALTER TABLE beylik_onay ADD COLUMN IF NOT EXISTS karar_notu TEXT NOT NULL DEFAULT '';
ALTER TABLE beylik_onay ADD COLUMN IF NOT EXISTS karar_veren INT REFERENCES players(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_onay_beylik ON beylik_onay (beylik_id, durum);

-- 6) hukuk tablosu
CREATE TABLE IF NOT EXISTS hukuk (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  konu       TEXT NOT NULL,
  karar      TEXT NOT NULL DEFAULT '',
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hukuk_beylik ON hukuk (beylik_id, at DESC);

-- 7) Admin yetkisi
INSERT INTO game_config (key, value, note) VALUES
 ('admin_user', '', 'Yonetici yetkisi verilecek kullanici adi')
ON CONFLICT (key) DO NOTHING;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM players WHERE admin = TRUE;
  RAISE NOTICE 'schema_v63: kurulum tamam — % yonetici var.', n;
END $$;
