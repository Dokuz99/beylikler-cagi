-- BEYLİKLER ÇAĞI - Ağıl araçları: bıçak ve kova
-- Kesim ve kırpma bıçak ister, süt sağma kova ister. Yumurta toplama araçsızdır.
-- Araçlar pazarda satılır; iş boyunca oyuncuda kalır, bitince envanterde kalır.

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('bicak', 'Bıçak', '🔪', 'alet', 1),
 ('kova',  'Kova',  '🪣', 'alet', 2)
ON CONFLICT (id) DO NOTHING;

-- Pazarda bıçak ve kova: 10 akçe, 1 adet (her beyliğe)
-- [kaldirildi] INSERT INTO pazar (beylik_id, satici, item_id, fiyat, adet)
SELECT b.id, 'beylik', v.item_id, 10, 1
FROM beyliks b
CROSS JOIN (VALUES ('bicak'), ('kova')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM pazar p
   WHERE p.beylik_id = b.id AND p.satici = 'beylik' AND p.item_id = v.item_id
);

-- Beyliğin envanterine de araç koy (ilan verirken ödünç araç buradan çıkar)
INSERT INTO beylik_envanter (beylik_id, item_id, qty)
SELECT b.id, v.item_id, 5
FROM beyliks b
CROSS JOIN (VALUES ('bicak'), ('kova')) AS v(item_id)
ON CONFLICT (beylik_id, item_id) DO NOTHING;

INSERT INTO game_config (key, value, note) VALUES
 ('kesim_arac',  '"bicak"', 'Kesim için gereken araç'),
 ('kirpma_arac', '"bicak"', 'Kırpma için gereken araç'),
 ('sut_arac',    '"kova"',  'Süt sağma için gereken araç'),
 ('yumurta_arac','null',    'Yumurta toplama araç istemez')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- Oyuncuların envanterinde yoksa birer araç ver (iş yapabilsinler)
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, v.item_id, 1
FROM players p
CROSS JOIN (VALUES ('bicak'), ('kova')) AS v(item_id)
WHERE NOT EXISTS (
  SELECT 1 FROM inventory i WHERE i.player_id = p.id AND i.item_id = v.item_id
);

DO $$
DECLARE o INT;
BEGIN
  SELECT COUNT(*) INTO o FROM players;
  RAISE NOTICE 'schema_v26: bıçak ve kova hazır (oyuncu=%)', o;
END $$;
