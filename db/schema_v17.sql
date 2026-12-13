-- BEYLİKLER ÇAĞI - Başlangıç paketi: 100 akçe + 2 ekmek
-- Oyuncu kayıt olduğunda 100 akçe ve envanterinde 2 ekmek ile başlar.
-- Bu değerler game_config'ten okunur; sonradan değiştirmek istersen
-- tek satır güncellemek yeterli.

INSERT INTO game_config (key, value, note) VALUES
 ('baslangic_akce',  '100', 'Yeni oyuncunun başlayacağı akçe'),
 ('baslangic_ekmek', '2',   'Yeni oyuncunun envanterinde başlayacağı ekmek')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- Ekmek ürünü katalogda olsun
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('ekmek', 'Ekmek', '🍞', 'yiyecek', 1)
ON CONFLICT (id) DO NOTHING;

-- Deneme sürümü ölçüsü: mevcut oyuncuların akçesini 100'e çek
-- (deneme sırasında eşit başlangıç için; kaldırılacak)
UPDATE players SET akce = 100;

-- Envanterinde ekmek olmayan herkese 2 ekmek ver
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, 'ekmek', 2
FROM players p
WHERE NOT EXISTS (
  SELECT 1 FROM inventory i WHERE i.player_id = p.id AND i.item_id = 'ekmek'
);

-- Kontrol kaydı
DO $$
DECLARE oyuncu INT; ekmek INT;
BEGIN
  SELECT COUNT(*) INTO oyuncu FROM players;
  SELECT COUNT(*) INTO ekmek FROM inventory WHERE item_id = 'ekmek';
  RAISE NOTICE 'schema_v17: oyuncu=%, ekmek kaydı=%', oyuncu, ekmek;
END $$;
