-- BEYLİKLER ÇAĞI - Maden düzeni: gümüş yerine demir, altından yan ürün
-- 1) Taşhisar'ın gümüş madeni demir oldu.
-- 2) Altın madeni kazılırken 3 işte 1 kez yan ürün olarak gümüş çıkar.

-- Taşhisar: gümüş -> demir
UPDATE kaynaklar SET urun_id = 'demir'
 WHERE tip = 'maden' AND urun_id = 'gumus'
   AND NOT EXISTS (SELECT 1 FROM kaynaklar k2
                    WHERE k2.beylik_id = kaynaklar.beylik_id
                      AND k2.tip = 'maden' AND k2.urun_id = 'demir');

-- Kalan gümüş kaynak kaydı varsa (karışıklık olmasın) kaldır
DELETE FROM kaynaklar WHERE tip = 'maden' AND urun_id = 'gumus';

-- Demir ürünü katalogda olsun
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('demir', 'Demir', '⛓️', 'maden', 3)
ON CONFLICT (id) DO NOTHING;

-- Altın madenine yan ürün tanımı: 3'te 1 gümüş
ALTER TABLE kaynaklar ADD COLUMN IF NOT EXISTS yan_urun TEXT;
ALTER TABLE kaynaklar ADD COLUMN IF NOT EXISTS yan_oran INT NOT NULL DEFAULT 0;

UPDATE kaynaklar SET yan_urun = 'gumus', yan_oran = 3
 WHERE tip = 'maden' AND urun_id = 'altin';

-- Demir ve altın kaynaklarına rezerv ver (yoksa)
UPDATE kaynaklar
   SET rezerv_max = COALESCE(rezerv_max, GREATEST(400, verim * 60)),
       rezerv     = COALESCE(rezerv,     GREATEST(400, verim * 60))
 WHERE tip = 'maden' AND rezerv_max IS NULL;

INSERT INTO game_config (key, value, note) VALUES
 ('maden_yan_urun_oran', '3', 'Altın kazılırken kaç işte bir gümüş çıkar (3 = 3 işte 1)')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

DO $$
DECLARE n INT; a INT;
BEGIN
  SELECT COUNT(*) INTO n FROM kaynaklar WHERE tip='maden';
  SELECT COUNT(*) INTO a FROM kaynaklar WHERE tip='maden' AND urun_id='altin' AND yan_urun='gumus';
  RAISE NOTICE 'schema_v43: maden düzeni hazır — maden=%, altın yan ürün=%', n, a;
END $$;
