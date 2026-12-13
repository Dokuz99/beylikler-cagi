-- BEYLİKLER ÇAĞI - Doğa işleri: maden beyliğe, ücret sınırı
-- Yalnızca MADEN çıkarma işi beyliğin deposuna gider ve bu iş için çalışana
-- akçe ödenir. Balık ve kereste oyuncunun envanterinde kalır, ücret alınmaz.
-- Ücreti beylik değiştirebilir; üst sınır 50 akçe, varsayılan 10 akçe.

INSERT INTO game_config (key, value, note) VALUES
 ('doga_ucret',            '10',  'Maden çalışması başına çalışana ödenen akçe'),
 ('doga_ucret_ust_sinir',  '50',  'Beyliğin belirleyebileceği en yüksek doğa işi ücreti'),
 ('maden_beylige',         'true','Maden çıktısı beyliğin deposuna gider mi'),
 ('balik_oyuncuda',        'true','Balık oyuncunun envanterinde kalır'),
 ('odun_oyuncuda',         'true','Kereste oyuncunun envanterinde kalır')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- Beylik lerin kendi belirlediği ücret (varsayılan 10)
ALTER TABLE beyliks ADD COLUMN IF NOT EXISTS doga_ucret INT NOT NULL DEFAULT 10;
UPDATE beyliks SET doga_ucret = 10 WHERE doga_ucret IS NULL OR doga_ucret < 1;

-- Ücretin üst sınırı aşılmamış olsun
UPDATE beyliks SET doga_ucret = 50 WHERE doga_ucret > 50;

DO $$
DECLARE b INT;
BEGIN
  SELECT COUNT(*) INTO b FROM beyliks;
  RAISE NOTICE 'schema_v22: doğa işi ücreti hazır (varsayılan 10, üst sınır 50), beylik=%', b;
END $$;
