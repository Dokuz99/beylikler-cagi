-- BEYLİKLER ÇAĞI - Giysi ve takı: yenilebilir değil, giyilebilir
-- Terzide üretilen giysiler yemek listesinde görünüyordu; bu düzeltilir.
-- Karizma etkisi ayrı tabloda tutulur; karakterde kadın/erkek seçimi vardır.

-- Giysi ve takılar yemek listesinden silinir
DELETE FROM yemek_etkileri
 WHERE item_id IN ('yuzuk','kolye','kupe','taki_kemer','eldiven','kemer',
                   'sapka','gomlek','pantalon','kaftan','corap','salvar',
                   'ayakkabi','bot');

-- Karizma etkileri: giyilebilir eşya tablosu
CREATE TABLE IF NOT EXISTS giysi_etkileri (
  item_id  TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  karizma  INT NOT NULL DEFAULT 0,
  cinsiyet TEXT NOT NULL DEFAULT 'her'
);
INSERT INTO giysi_etkileri (item_id, karizma, cinsiyet) VALUES
 ('yuzuk', 2, 'her'), ('kolye', 4, 'her'), ('kupe', 6, 'her'),
 ('taki_kemer', 10, 'her'), ('eldiven', 1, 'her'), ('kemer', 1, 'her'),
 ('sapka', 1, 'her'), ('gomlek', 1, 'her'), ('pantalon', 2, 'her'),
 ('kaftan', 3, 'her'), ('corap', 1, 'her'), ('salvar', 1, 'her'),
 ('ayakkabi', 1, 'her'), ('bot', 2, 'her')
ON CONFLICT (item_id) DO UPDATE
  SET karizma = EXCLUDED.karizma;

-- Oyuncunun cinsiyeti: karakter sayfasındaki figür buna göre çizilir
ALTER TABLE players ADD COLUMN IF NOT EXISTS cinsiyet TEXT NOT NULL DEFAULT 'erkek';
UPDATE players SET cinsiyet = 'erkek' WHERE cinsiyet NOT IN ('erkek','kadin');

-- Giyilen eşyalar: hangi oyuncu neyi giymiş
CREATE TABLE IF NOT EXISTS giyilenler (
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  giyildi    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, item_id)
);

DO $$
DECLARE y INT; g INT;
BEGIN
  SELECT COUNT(*) INTO y FROM yemek_etkileri
   WHERE item_id IN ('yuzuk','kolye','kupe','taki_kemer','eldiven','kemer',
                     'sapka','gomlek','pantalon','kaftan');
  SELECT COUNT(*) INTO g FROM giysi_etkileri;
  RAISE NOTICE 'schema_v47: giysi düzeni — yemekte kalan giysi=%, giysi etkisi=%', y, g;
END $$;
