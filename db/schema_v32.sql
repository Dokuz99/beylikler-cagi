-- BEYLİKLER ÇAĞI - Beylik Merkezi: satılık adet takibi
-- Beylik kaç tarla, ağıl ve hayvan satışa çıkaracağını belirler.
-- Satılan her birim burada kaydedilir; kalan = ilan edilen - satılan.

CREATE TABLE IF NOT EXISTS beylik_satis (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  tur        TEXT NOT NULL CHECK (tur IN ('tarla','agil','tavuk','koyun','inek','dana')),
  player_id  INT REFERENCES players(id) ON DELETE SET NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_beylik_satis ON beylik_satis (beylik_id, tur);

-- Beyliğin satışa çıkardığı adetler (ayarlar tablosunda tutulur)
INSERT INTO ayarlar (anahtar, deger) VALUES
 ('adet_tarla', '100'),
 ('adet_agil',  '50'),
 ('adet_tavuk', '20'),
 ('adet_koyun', '20'),
 ('adet_inek',  '20'),
 ('adet_dana',  '20')
ON CONFLICT (anahtar) DO NOTHING;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM beyliks;
  RAISE NOTICE 'schema_v32: satılık adet takibi hazır — beylik=%', n;
END $$;
