-- BEYLİKLER ÇAĞI - İş ilanında ilanı veren görünsün
-- veren_id : oyuncunun kendi ilanı (tarla/ağıl) — ilanı veren oyuncu
-- acan_id  : beylik adına açan yetkili (ilan "Beylik" sayılır)

ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS acan_id INT REFERENCES players(id) ON DELETE SET NULL;

-- Beylik ilanlarında veren_id zaten boştur; eski kayıtlarda tutarlılık için
-- veren_id dolu olanlar oyuncu ilanı, boş olanlar beylik ilanı sayılır.
UPDATE ilanlar SET acan_id = NULL WHERE veren_id IS NULL AND acan_id IS NOT NULL AND FALSE;

CREATE INDEX IF NOT EXISTS idx_ilanlar_veren ON ilanlar (veren_id);
CREATE INDEX IF NOT EXISTS idx_ilanlar_acan ON ilanlar (acan_id);

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM ilanlar;
  RAISE NOTICE 'schema_v39: ilan veren bilgisi hazır — ilan=%', n;
END $$;
