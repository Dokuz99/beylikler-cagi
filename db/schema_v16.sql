-- BEYLİKLER ÇAĞI - Pazar stoklarını her açılışta tazele
-- Ekmek, balta, kazma ve olta: her biri 10 akçe, 1 adet.
-- schema_v15.sql yalnızca "kayıt yoksa" ekliyordu; biri satın alınca stok
-- tükeniyor ve bir daha gelmiyordu. Bu dosya adedi ve fiyatı her açılışta
-- istenen değere çeker, eksik kayıtları da ekler.

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('ekmek', 'Ekmek',       '🍞', 'yiyecek', 1),
 ('balta', 'Demir Balta', '🪓', 'alet',    2),
 ('kazma', 'Kazma',       '⛏️', 'alet',    2),
 ('olta',  'Olta',        '🎣', 'alet',    1)
ON CONFLICT (id) DO NOTHING;

-- Eksik olanları ekle (her beylik için dört ürün)
INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 10, 1
FROM beyliks b
CROSS JOIN (VALUES ('ekmek'), ('balta'), ('kazma'), ('olta')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici = 'beylik' AND p.item_id = v.item_id
);

-- Var olanların fiyat ve adedini istenen değere çek (stok tazelenir)
UPDATE pazar SET fiyat = 10, adet = 1
 WHERE satici = 'beylik' AND item_id IN ('ekmek','balta','kazma','olta');

-- Beyliğin envanterinde ödünç verilecek alet bulunsun
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 2
FROM beyliks b
CROSS JOIN (VALUES ('balta'), ('kazma'), ('olta')) AS v(item_id)
ON CONFLICT (beylik_id, item_id) DO NOTHING;

-- Kontrol kaydı: her açılışta kaç satır olduğunu yazar
DO $$
DECLARE toplam INT;
BEGIN
  SELECT COUNT(*) INTO toplam FROM pazar
   WHERE satici='beylik' AND item_id IN ('ekmek','balta','kazma','olta') AND adet > 0;
  RAISE NOTICE 'schema_v16: pazardaki dört ürün satırı: %', toplam;
END $$;
