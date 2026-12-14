-- BEYLİKLER ÇAĞI - Maden rezervi
-- Her madenin bir rezervi vardır; sayı oyuncuya gösterilmez.
-- Doluluk yalnızca renkli nokta ile belli olur:
--   yeşil  : bol      (rezerv %60 ve üzeri)
--   sarı   : azalıyor (rezerv %25 - %60)
--   kırmızı: tükeniyor(rezerv %25 altı)
-- Çıkan ürün miktarı da rezerve göre değişir: bol maden çok, tükenen az verir.

ALTER TABLE kaynaklar ADD COLUMN IF NOT EXISTS rezerv NUMERIC(10,2);
ALTER TABLE kaynaklar ADD COLUMN IF NOT EXISTS rezerv_max NUMERIC(10,2);
ALTER TABLE kaynaklar ADD COLUMN IF NOT EXISTS tukenme_tarihi TIMESTAMPTZ;

-- Mevcut madenlere başlangıç rezervi ver (verim değerine göre)
UPDATE kaynaklar
   SET rezerv_max = GREATEST(400, verim * 60),
       rezerv     = GREATEST(400, verim * 60)
 WHERE tip = 'maden' AND rezerv_max IS NULL;

-- Rezervle ilgili ayarlar
INSERT INTO game_config (key, value, note) VALUES
 ('maden_verim_min',      '3',  'Bol rezervli madenden çıkan en az ürün'),
 ('maden_verim_max',      '12', 'Bol rezervli madenden çıkan en çok ürün'),
 ('maden_rezerv_yesil',   '60', 'Yeşil nokta sınırı (rezerv yüzdesi)'),
 ('maden_rezerv_sari',    '25', 'Sarı nokta sınırı (rezerv yüzdesi)'),
 ('maden_tukenme_orani',  '15', 'Bir işte rezervin en çok yüzde kaçı çekilir'),
 ('maden_kendine_gelme',  '2',  'Her iş günü rezervin yüzde kaçı geri gelir')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM kaynaklar WHERE tip='maden';
  RAISE NOTICE 'schema_v42: maden rezervi hazır — maden=%', n;
END $$;
