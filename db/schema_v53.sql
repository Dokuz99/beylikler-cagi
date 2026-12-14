-- BEYLİKLER ÇAĞI - Giysi etkisi özellik dolduğunda üstüne eklenir
-- Oyuncunun karizması 250'ye (üst sınır) ulaştıysa, giydiği eşyaların
-- karizma etkisi ayrı tutulur ve görünen toplam = taban + giysi olur.
-- Böylece "özellikler fullenince giyilenler + olarak eklenir".

ALTER TABLE players ADD COLUMN IF NOT EXISTS giysi_karizma INT NOT NULL DEFAULT 0;
UPDATE players SET giysi_karizma = 0 WHERE giysi_karizma IS NULL;

-- Görünen karizma sütununun üst sınırı gevşetilir: 250 + giysi toplamı
ALTER TABLE players DROP CONSTRAINT IF EXISTS players_karizma_check;
ALTER TABLE players ADD CONSTRAINT players_karizma_check
  CHECK (karizma BETWEEN 0 AND 1000);

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM players WHERE giysi_karizma > 0;
  RAISE NOTICE 'schema_v53: giysi karizması hazır — kayıt=%', n;
END $$;
