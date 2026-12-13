-- BEYLİKLER ÇAĞI - Deneme ölçüsü: oyunculara 2000 akçe
-- Şu an deneme için. Bu satır ileride kaldırılacak.

INSERT INTO game_config (key, value, note) VALUES
 ('baslangic_akce', '2000', 'Yeni oyuncunun başlayacağı akçe (deneme)')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

-- Mevcut oyuncuların akçesini 2000'e çek
UPDATE players SET akce = 2000;

DO $$
DECLARE o INT;
BEGIN
  SELECT COUNT(*) INTO o FROM players;
  RAISE NOTICE 'schema_v24: oyuncu=% akçesi 2000 yapıldı (deneme)', o;
END $$;
