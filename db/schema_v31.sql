-- BEYLİKLER ÇAĞI - Beylik yönetimi: vergi, saygınlık, taht
-- Vergi oranını beylik %0-100 arasında ayarlar. Saygınlığı kasa durumu,
-- kıtlık, hastalık ve savaş belirler. Ticaret yolları şimdilik kaldırıldı.
-- Taht (divan) beyliğe kayıtlı herkese açıktır.

ALTER TABLE beyliks ADD COLUMN IF NOT EXISTS vergi_oran INT NOT NULL DEFAULT 5;
ALTER TABLE beyliks ALTER COLUMN vergi_oran SET DEFAULT 5;

-- Oran 0-100 arasında kalsın
UPDATE beyliks SET vergi_oran = 5 WHERE vergi_oran IS NULL OR vergi_oran < 0;
UPDATE beyliks SET vergi_oran = 100 WHERE vergi_oran > 100;

-- Beylik göstergeleri: kıtlık ve hastalık (savaş sonra eklenecek)
ALTER TABLE beyliks ADD COLUMN IF NOT EXISTS kutluk BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE beyliks ADD COLUMN IF NOT EXISTS hastalik BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE beyliks ADD COLUMN IF NOT EXISTS savas BOOLEAN NOT NULL DEFAULT FALSE;

-- Taht: beylikte oturan (divan/taht sahibi) oyuncu
CREATE TABLE IF NOT EXISTS taht (
  beylik_id   INT PRIMARY KEY REFERENCES beyliks(id) ON DELETE CASCADE,
  player_id   INT REFERENCES players(id) ON DELETE SET NULL,
  oturdu      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Saygınlık geçmişi: hangi olay ne kadar değiştirdi
CREATE TABLE IF NOT EXISTS sayginlik_log (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  degisim    NUMERIC(5,2) NOT NULL,
  sebep      TEXT NOT NULL,
  yeni_deger NUMERIC(5,2) NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sayginlik_log ON sayginlik_log (beylik_id, at DESC);

-- Vergi ve saygınlık ayarları
INSERT INTO game_config (key, value, note) VALUES
 ('vergi_varsayilan',      '5',   'Beyliğin varsayılan vergi oranı (%)'),
 ('sayginlik_kasa_dolu',   '150', 'Kasa bu akçenin üstündeyse saygınlık artar'),
 ('sayginlik_kasa_bos',    '50',  'Kasa bu akçenin altındaysa saygınlık düşer'),
 ('sayginlik_kasa_adim',   '1',   'Kasa durumuna göre günlük saygınlık değişimi'),
 ('sayginlik_kutluk_adim', '3',   'Kıtlık günü saygınlık kaybı'),
 ('sayginlik_hastalik_adim','2',  'Hastalık günü saygınlık kaybı'),
 ('sayginlik_savas_adim',  '5',   'Savaş günü saygınlık kaybı'),
 ('sayginlik_ust',         '200', 'Saygınlığın üst sınırı')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

DO $$
DECLARE b INT;
BEGIN
  SELECT COUNT(*) INTO b FROM beyliks;
  RAISE NOTICE 'schema_v31: beylik yönetimi hazır (vergi, saygınlık, taht) — beylik=%', b;
END $$;
