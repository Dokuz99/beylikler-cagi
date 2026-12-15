-- BEYLIKLER CAGI - Eksik offices tablosu, sutunlari ve admin yetkisi
-- schema_v58 icindeki ALTER satirlari offices tablosu YOKKEN calismaz;
-- PostgreSQL dosyayi tek islem olarak calistirdigi icin o dosya butunuyle
-- geri alinir. Burada once tablo kurulur, sonra eksik sutunlar eklenir.

-- 1) Divan gorevleri tablosu (yoksa kur)
CREATE TABLE IF NOT EXISTS offices (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  gorev      TEXT NOT NULL,
  aktif      BOOLEAN NOT NULL DEFAULT TRUE,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_offices_beylik ON offices (beylik_id, aktif);

-- 2) Eksik sutunlar: v58 bunlari ekleyememisti, panel o.kaynak ariyordu
ALTER TABLE offices ADD COLUMN IF NOT EXISTS veren_id INT REFERENCES players(id) ON DELETE SET NULL;
ALTER TABLE offices ADD COLUMN IF NOT EXISTS kaynak TEXT NOT NULL DEFAULT 'secim';

-- 3) Ayni beylikte ayni gorev birden fazla kiside olmasin
CREATE UNIQUE INDEX IF NOT EXISTS idx_offices_gorev_tek
  ON offices (beylik_id, gorev) WHERE aktif = TRUE;

-- 4) v58'in kuramadigi tablolar
CREATE TABLE IF NOT EXISTS gorev_yetkileri (
  gorev      TEXT NOT NULL,
  islem      TEXT NOT NULL,
  aciklama   TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (gorev, islem)
);

INSERT INTO gorev_yetkileri (gorev, islem, aciklama) VALUES
 ('defterdar',  'vergi',    'Vergi oranini onerir (bey onaylar)'),
 ('defterdar',  'fiyat',    'Tarla, agil ve hayvan fiyatlarini onerir'),
 ('sancakbeyi', 'savas',    'Savas baslatir ve asker toplama cagrisi yapar'),
 ('sancakbeyi', 'nobet',    'Guvenlik icin nobetci asker ilani verir'),
 ('kadi',       'hukuk',    'Sikayetleri yanitlar, hukuk islerine bakar'),
 ('beylerbeyi', 'ilan',     'Beylik adina ilan onerir (bey onaylar)')
ON CONFLICT (gorev, islem) DO UPDATE SET aciklama = EXCLUDED.aciklama;
DELETE FROM gorev_yetkileri WHERE gorev = 'bey';

-- beylik_onay: v58'de kurulmus olabilir; yoksa kur, varsa DOKUNMA.
-- Tablo varsa sutunlari degistirmeye calismak tur uyusmazligi yaratir.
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
      durum       TEXT NOT NULL DEFAULT 'bekliyor'
                  CHECK (durum IN ('bekliyor','onaylandi','reddedildi')),
      at          TIMESTAMPTZ NOT NULL DEFAULT now(),
      karar_at    TIMESTAMPTZ
    );
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_onay_beylik ON beylik_onay (beylik_id, durum);

CREATE TABLE IF NOT EXISTS hukuk (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  konu       TEXT NOT NULL,
  karar      TEXT NOT NULL DEFAULT '',
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hukuk_beylik ON hukuk (beylik_id, at DESC);

-- 5) Admin yetkisi: v34'un atamasi bos kalmisti
INSERT INTO game_config (key, value, note) VALUES
 ('admin_user', '', 'Yonetici yetkisi verilecek kullanici adi')
ON CONFLICT (key) DO NOTHING;

UPDATE players SET admin = TRUE WHERE lower(username) = lower('KULLANICI_ADIN');

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM players WHERE admin = TRUE;
  IF n = 0 THEN
    RAISE WARNING 'schema_v59: admin yok! UPDATE satirindaki kullanici adini duzelt.';
  ELSE
    RAISE NOTICE 'schema_v59: % yonetici hazir.', n;
  END IF;
END $$;
