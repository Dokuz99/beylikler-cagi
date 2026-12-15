-- BEYLİKLER ÇAĞI - Balık limiti (rezerv)
-- Denizdeki balık bir rezerve bağlıdır; sayı oyuncuya gösterilmez.
-- Doluluk renkli nokta ile belirginir:
--   yeşil  : bol      (rezerv %60 ve üzeri)
--   sarı   : azalıyor (rezerv %25 - %60)
--   kırmızı: tükeniyor(rezerv %25 altı)
-- Rezerv ayarları admin panelinden düzenlenir.

ALTER TABLE kaynaklar ADD COLUMN IF NOT EXISTS rezerv NUMERIC(10,2);
ALTER TABLE kaynaklar ADD COLUMN IF NOT EXISTS rezerv_max NUMERIC(10,2);

-- Balık kaynağına başlangıç rezervi ver (yoksa)
UPDATE kaynaklar
   SET rezerv_max = COALESCE(rezerv_max, GREATEST(300, verim * 60)),
       rezerv     = COALESCE(rezerv,     GREATEST(300, verim * 60))
 WHERE tip = 'balik' AND rezerv_max IS NULL;

-- Balık rezerv ayarları: admin panelinden değiştirilebilir
INSERT INTO game_config (key, value, note) VALUES
 ('balik_rezerv_yesil',   '60', 'Yeşil nokta sınırı (balık rezerv yüzdesi)'),
 ('balik_rezerv_sari',    '25', 'Sarı nokta sınırı (balık rezerv yüzdesi)'),
 ('balik_tukenme_orani',  '10', 'Bir işte rezervin en çok yüzde kaçı çekilir'),
 ('balik_kendine_gelme',  '3',  'Her iş günü balık rezervinin yüzde kaçı geri gelir')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM kaynaklar WHERE tip='balik';
  RAISE NOTICE 'schema_v56: balık limiti hazır — balık kaynağı=%', n;
END $$;
