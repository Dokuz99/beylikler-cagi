-- BEYLİKLER ÇAĞI - Beylik envanteri: açılışta temel ihtiyaçlar 50 adet
-- Ürün yoksa 50 adet eklenir. Eksildiğinde geri gelmez; bu yalnızca
-- oyunun başlangıç stoğudur.

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('ekmek', 'Ekmek',  '🍞', 'yiyecek', 1),
 ('misir', 'Mısır',  '🌽', 'yiyecek', 1),
 ('sebze', 'Sebze',  '🥬', 'yiyecek', 1),
 ('balik', 'Balık',  '🐟', 'yiyecek', 2),
 ('sut',   'Süt',    '🥛', 'yiyecek', 1),
 ('et',    'Çiğ Et', '🥩', 'hammadde', 2),
 ('kazma', 'Kazma',  '⛏️', 'alet', 2),
 ('balta', 'Demir Balta', '🪓', 'alet', 2),
 ('olta',  'Olta',   '🎣', 'alet', 1),
 ('bicak', 'Bıçak',  '🔪', 'alet', 1),
 ('kova',  'Kova',   '🪣', 'alet', 1),
 ('kereste','Kereste','🪵', 'hammadde', 3),
 ('odun',   'Odun',   '🪵', 'hammadde', 3)
ON CONFLICT (id) DO NOTHING;

-- Her beyliğe temel ürünlerden 50 adet koy (yoksa ekle, azsa 50'ye tamamla)
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 50
  FROM beyliks b
  CROSS JOIN (VALUES
    ('ekmek'), ('misir'), ('sebze'), ('balik'), ('sut'), ('et'),
    ('kazma'), ('balta'), ('olta'), ('bicak'), ('kova'),
    ('kereste'), ('odun')) AS v(item_id)
 WHERE NOT EXISTS (
   SELECT 1 FROM beylik_envanter be
    WHERE be.beylik_id = b.id AND be.item_id = v.item_id);

-- NOT: Eksilen ürünler geri gelmez. Bu yalnızca açılıştaki başlangıç stoğudur;
-- beylik sonrasında kendi üretimi ve alışverişiyle idare eder.

DO $$
DECLARE n INT; b INT;
BEGIN
  SELECT COUNT(*) INTO n FROM beylik_envanter;
  SELECT COUNT(DISTINCT beylik_id) INTO b FROM beylik_envanter;
  RAISE NOTICE 'schema_v55: temel ihtiyaçlar 50 adet — kayıt=%, beylik=%', n, b;
END $$;
