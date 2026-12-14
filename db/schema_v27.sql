-- BEYLİKLER ÇAĞI - Tarla ve ağıl için iş ilanı; tarla/ağıl kilidi; tek hayvan çeşidi
-- Oyuncular kendi tarlası ve ağılı için ilan açabilir. Ücret en fazla 50 akçe.
-- İşçi işi aldığında tarla/ağıl kilitlenir; iş bitene kadar orada çalışılamaz.
-- Bir ağılda yalnızca TEK çeşit hayvan beslenir.

-- İlan tablosuna tarla/ağıl tipleri ve kilit alanları
ALTER TABLE ilanlar DROP CONSTRAINT IF EXISTS ilanlar_tip_check;
ALTER TABLE ilanlar ADD CONSTRAINT ilanlar_tip_check
  CHECK (tip IN ('odun','maden','tarla','agil'));

ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS veren_id INT REFERENCES players(id) ON DELETE CASCADE;
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS tarla_id INT REFERENCES tarlalar(id) ON DELETE CASCADE;
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS agil_id  INT REFERENCES agillar(id) ON DELETE CASCADE;
ALTER TABLE ilanlar ALTER COLUMN urun_id DROP NOT NULL;
ALTER TABLE ilanlar ALTER COLUMN arac_id DROP NOT NULL;

-- Kilit alanları: iş sürerken tarla/ağıl kilitli olur
ALTER TABLE tarlalar ADD COLUMN IF NOT EXISTS kilitli BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE agillar  ADD COLUMN IF NOT EXISTS kilitli BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE agillar  ADD COLUMN IF NOT EXISTS hayvan_turu TEXT;

-- Ağılda tek çeşit kuralı: mevcut ağıllarda en çok bulunan türü seç
UPDATE agillar a SET hayvan_turu = (
  SELECT h.tur FROM hayvanlar h
   WHERE h.agil_id = a.id AND h.kesildi = FALSE
   GROUP BY h.tur ORDER BY COUNT(*) DESC LIMIT 1
) WHERE a.hayvan_turu IS NULL;

INSERT INTO game_config (key, value, note) VALUES
 ('isci_ucret_ust_sinir', '50', 'Tarla/ağıl iş ilanında verilebilecek en yüksek ücret'),
 ('tek_hayvan_cesidi',    'true','Bir ağılda yalnızca tek çeşit hayvan beslenir')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

DO $$
DECLARE t INT; a INT;
BEGIN
  SELECT COUNT(*) INTO t FROM tarlalar;
  SELECT COUNT(*) INTO a FROM agillar;
  RAISE NOTICE 'schema_v27: ilan tipleri genişletildi (tarla=%, ağıl=%)', t, a;
END $$;
