-- BEYLİKLER ÇAĞI - Balta başı ve kazma başı simgeleri
-- Balta başı: ağzı keskin demir baş · Kazma başı: iki uçlu sivri demir baş
-- Sopa: düz ahşap sap. Üçü de tek bakışta ayırt edilsin.

UPDATE items SET simge = '🪓', ad = 'Balta Başı'
 WHERE id = 'balta_basi' AND simge <> '🪓';

UPDATE items SET simge = '⛏️', ad = 'Kazma Başı'
 WHERE id = 'kazma_basi' AND simge <> '⛏️';

UPDATE items SET simge = '🪵', ad = 'Sopa'
 WHERE id = 'sopa' AND simge <> '🪵';

-- Demir balta ve kazmanın kendi simgeleri korunur (🪓 ve ⛏️).
-- Ayırt edilebilmesi için tamamlanmış aletlerin adları belirginleştirilir.
UPDATE items SET ad = 'Demir Balta' WHERE id = 'balta' AND ad <> 'Demir Balta';
UPDATE items SET ad = 'Kazma'      WHERE id = 'kazma' AND ad <> 'Kazma';

DO $$
DECLARE b TEXT; k TEXT; s TEXT;
BEGIN
  SELECT simge INTO b FROM items WHERE id='balta_basi';
  SELECT simge INTO k FROM items WHERE id='kazma_basi';
  SELECT simge INTO s FROM items WHERE id='sopa';
  RAISE NOTICE 'schema_v49: parça simgeleri — balta başı=%, kazma başı=%, sopa=%', b, k, s;
END $$;
