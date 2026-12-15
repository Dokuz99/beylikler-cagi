-- BEYLİKLER ÇAĞI - Divan görev yetkileri ve bey onayı
-- Her görev belirli işlemleri yapabilir. Görevlinin yaptığı işlem
-- doğrudan uygulanmaz; beyin onayına düşer. Bey onaylayınca tamamlanır.

-- Görev yetkileri: hangi görev hangi işlemi yapabilir
CREATE TABLE IF NOT EXISTS gorev_yetkileri (
  gorev      TEXT NOT NULL,
  islem      TEXT NOT NULL,          -- 'vergi' | 'fiyat' | 'ilan' | 'envanter' | 'durum'
  aciklama   TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (gorev, islem)
);

-- Bey hiçbir işlemi doğrudan yapmaz; yalnızca gelen taleplere onay ya da
-- red verir. Bu yüzden 'bey' satırı yoktur.
INSERT INTO gorev_yetkileri (gorev, islem, aciklama) VALUES
 ('defterdar',  'vergi',    'Vergi oranını önerir (bey onaylar)'),
 ('defterdar',  'fiyat',    'Tarla, ağıl ve hayvan fiyatlarını önerir'),
 ('sancakbeyi', 'savas',    'Savaş başlatır ve asker toplama çağrısı yapar'),
 ('sancakbeyi', 'nobet',    'Güvenlik için nöbetçi asker ilanı verir (1 gün, 20 akçe, 3-5 kişi)'),
 ('kadi',       'hukuk',    'Şikayetleri yanıtlar, hukuk işlerine bakar'),
 ('beylerbeyi', 'ilan',     'Beylik adına ilan önerir (bey onaylar)')
ON CONFLICT (gorev, islem) DO UPDATE SET aciklama = EXCLUDED.aciklama;

-- Bey görevlisi artık işlem yapmaz; eski bey yetkileri temizlenir
DELETE FROM gorev_yetkileri WHERE gorev = 'bey';

-- Nöbetçi ilanı ayarları
INSERT INTO game_config (key, value, note) VALUES
 ('nobet_ucret',  '20', 'Nöbetçi ilanı ücreti (akçe, 1 gün)'),
 ('nobet_min',    '3',  'En az nöbetçi sayısı'),
 ('nobet_max',    '5',  'En çok nöbetçi sayısı'),
 ('nobet_gun',    '1',  'Nöbet süresi (iş günü)')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

-- Onay bekleyen işlemler
CREATE TABLE IF NOT EXISTS beylik_onay (
  id          BIGSERIAL PRIMARY KEY,
  beylik_id   INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  islem       TEXT NOT NULL,          -- vergi | fiyat | ilan | envanter | savas | nobet | hukuk
  veri        JSONB NOT NULL,         -- uygulanacak değişiklik
  isteyen     INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  durum       TEXT NOT NULL DEFAULT 'bekliyor'
              CHECK (durum IN ('bekliyor','onaylandi','reddedildi')),
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  karar_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_onay_beylik ON beylik_onay (beylik_id, durum);


-- Kadı kararları: şikayet ve verilen karar
CREATE TABLE IF NOT EXISTS hukuk (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  konu       TEXT NOT NULL,
  karar      TEXT NOT NULL DEFAULT '',
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_hukuk_beylik ON hukuk (beylik_id, at DESC);

DO $$
DECLARE y INT;
BEGIN
  SELECT COUNT(*) INTO y FROM gorev_yetkileri;
  RAISE NOTICE 'schema_v58: görev yetkileri ve onay sistemi hazır — yetki=%', y;
END $$;

-- Aynı beylikte aynı görev birden fazla kişide olamaz:
-- yalnızca aktif görevler için tek kayıt kuralı.
CREATE UNIQUE INDEX IF NOT EXISTS idx_offices_gorev_tek
  ON offices (beylik_id, gorev) WHERE aktif = TRUE;

-- Adminin elle görev ataması için: kim kime hangi görevi verdi
ALTER TABLE offices ADD COLUMN IF NOT EXISTS veren_id INT REFERENCES players(id) ON DELETE SET NULL;
ALTER TABLE offices ADD COLUMN IF NOT EXISTS kaynak TEXT NOT NULL DEFAULT 'secim';
-- kaynak: 'secim' (seçimden geldi) | 'admin' (yönetici atadı)
