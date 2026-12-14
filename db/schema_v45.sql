-- BEYLİKLER ÇAĞI - Ağıl işlerinde araç: bıçak, kova, gerekiyorsa hiç
-- Kırpma ve kesim bıçak, süt sağma kova ister. Yumurta toplamada araç gerekmez.
-- Araçsız işlerde calismalar.arac_id boş kalabilsin (NOT NULL kısıtı kaldırılır).

ALTER TABLE calismalar ALTER COLUMN arac_id DROP NOT NULL;

-- Araç yoksa boş yazılabilsin diye kısıtı gevşet: geçersiz araç kaydı olmasın
DELETE FROM calismalar WHERE arac_id IS NOT NULL
   AND arac_id NOT IN (SELECT id FROM items);

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM calismalar WHERE arac_id IS NULL;
  RAISE NOTICE 'schema_v45: ağıl işlerinde araçsız kayıt hazır — boş araç=%', n;
END $$;
