-- BEYLİKLER ÇAĞI - Meslekler ve atölye
-- Her oyuncu bir meslek seçer; meslek şartları ve ücretleri aşağıdadır.
-- Üretim meslekten gelen tariflerle yapılır; her üretim belirli iş günü sürer.

-- Meslek kaydı: oyuncunun mesleği ve seçim zamanı
ALTER TABLE players ADD COLUMN IF NOT EXISTS meslek_at TIMESTAMPTZ;

-- Meslek şartları ve ücretleri ayarlara yazılır
-- Şartlar: guc / zeka / karizma · ücret: akçe
INSERT INTO game_config (key, value, note) VALUES
 ('meslek_kasap_guc',      '60',   'Kasap için Güç'),
 ('meslek_kasap_zeka',     '20',   'Kasap için Zeka'),
 ('meslek_kasap_ucret',    '500',  'Kasap ücreti'),
 ('meslek_terzi_karizma',  '25',   'Terzi için Karizma'),
 ('meslek_terzi_zeka',     '50',   'Terzi için Zeka'),
 ('meslek_terzi_ucret',    '1000', 'Terzi ücreti'),
 ('meslek_demirci_guc',    '80',   'Demirci için Güç'),
 ('meslek_demirci_zeka',   '40',   'Demirci için Zeka'),
 ('meslek_demirci_ucret',  '1500', 'Demirci ücreti'),
 ('meslek_sarraf_zeka',    '120',  'Sarraf için Zeka'),
 ('meslek_sarraf_karizma', '80',   'Sarraf için Karizma'),
 ('meslek_sarraf_ucret',   '3000', 'Sarraf ücreti'),
 ('meslek_doktor_zeka',    '200',  'Doktor için Zeka'),
 ('meslek_doktor_karizma', '60',   'Doktor için Karizma'),
 ('meslek_doktor_ucret',   '5000', 'Doktor ücreti'),
 ('meslek_doktor_kontenjan','50',  'Kaç oyuncuya 1 doktor düşer')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

-- Ürünler: alet, giysi ve takı kataloğu
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('balta',      'Demir Balta',   '🪓', 'alet',    2),
 ('kazma',      'Kazma',         '⛏️', 'alet',    2),
 ('olta',       'Olta',          '🎣', 'alet',    1),
 ('balta_basi', 'Balta Başı',    '🔨', 'parca',   2),
 ('kazma_basi', 'Kazma Başı',    '⛏️', 'parca',   2),
 ('sopa',       'Sopa',          '🪵', 'parca',   1),
 ('bicak',      'Bıçak',         '🔪', 'alet',    1),
 ('kova',       'Kova',          '🪣', 'alet',    1),
 ('eldiven',    'Eldiven',       '🧤', 'giysi',   0),
 ('kemer',      'Kemer',         '🎗️', 'giysi',   0),
 ('corap',      'Çorap',         '🧦', 'giysi',   0),
 ('sapka',      'Şapka',         '🎩', 'giysi',   0),
 ('gomlek',     'Gömlek',        '👕', 'giysi',   0),
 ('salvar',     'Şalvar',        '👖', 'giysi',   0),
 ('pantalon',   'Pantolon',      '👖', 'giysi',   0),
 ('ayakkabi',   'Ayakkabı',      '👞', 'giysi',   0),
 ('bot',        'Bot',           '🥾', 'giysi',   0),
 ('kaftan',     'Kaftan',        '🥻', 'giysi',   0),
 ('yuzuk',      'Yüzük',         '💍', 'taki',    0),
 ('kolye',      'Kolye',         '📿', 'taki',    0),
 ('kupe',       'Küpe',          '💠', 'taki',    0),
 ('taki_kemer', 'Taki Kemer',    '👑', 'taki',    0)
ON CONFLICT (id) DO NOTHING;

-- Takı ve giysilerin karizma etkisi (YEMEK DEĞİL: giyilebilir eşya)
CREATE TABLE IF NOT EXISTS giysi_etkileri (
  item_id  TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  karizma  INT NOT NULL DEFAULT 0,
  cinsiyet TEXT NOT NULL DEFAULT 'her'    -- 'kadin' | 'erkek' | 'her'
);
INSERT INTO giysi_etkileri (item_id, karizma, cinsiyet) VALUES
 ('yuzuk', 2, 'her'), ('kolye', 4, 'her'), ('kupe', 6, 'her'),
 ('taki_kemer', 10, 'her'),
 ('eldiven', 1, 'her'), ('kemer', 1, 'her'), ('sapka', 1, 'her'),
 ('gomlek', 1, 'her'), ('pantolon', 2, 'her'), ('kaftan', 3, 'her'),
 ('corap', 1, 'her'), ('salvar', 1, 'her'), ('ayakkabi', 1, 'her'),
 ('bot', 2, 'her')
ON CONFLICT (item_id) DO UPDATE
  SET karizma = EXCLUDED.karizma, cinsiyet = EXCLUDED.cinsiyet;

-- Giysi ve takılar yemek listesinden çıkarılsın (yenilebilir görünmesin)
DELETE FROM yemek_etkileri
 WHERE item_id IN ('yuzuk','kolye','kupe','taki_kemer','eldiven','kemer',
                   'sapka','gomlek','pantalon','kaftan','corap','salvar',
                   'ayakkabi','bot');

-- Üretim tarifleri: hangi meslek, hangi ürün, hangi malzeme, kaç iş günü
CREATE TABLE IF NOT EXISTS uretim_tarifleri (
  id         BIGSERIAL PRIMARY KEY,
  meslek     TEXT NOT NULL,
  urun_id    TEXT NOT NULL REFERENCES items(id),
  malzeme    JSONB NOT NULL,              -- {"deri": 2, "yun": 1}
  sure_gun   INT NOT NULL DEFAULT 1,
  gerek_guc  INT NOT NULL DEFAULT 0,
  gerek_zeka INT NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_tarif_meslek_urun
  ON uretim_tarifleri (meslek, urun_id);

INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 -- Demirci: önce parça üretir, sonra aleti birleştirir
 -- Balta başı ve kazma başı: 2 demir · Sopa: 1 kereste
 ('demirci', 'balta_basi', '{"demir": 2}',            1, 80, 40),
 ('demirci', 'kazma_basi', '{"demir": 2}',            1, 80, 40),
 ('demirci', 'sopa',       '{"kereste": 1}',          1, 40, 20),
 -- Balta ve kazma: baş + sopa
 ('demirci', 'balta',      '{"balta_basi": 1, "sopa": 1}', 1, 60, 30),
 ('demirci', 'kazma',      '{"kazma_basi": 1, "sopa": 1}', 1, 60, 30),
 ('demirci', 'bicak',      '{"demir": 1}',            1, 80, 40),
 ('demirci', 'kova',       '{"demir": 1}',            1, 80, 40),
 -- Terzi: deri ve yünü giysiye çevirir
 ('terzi', 'eldiven',  '{"deri": 1}',                 1, 0, 50),
 ('terzi', 'kemer',    '{"deri": 1}',                 1, 0, 50),
 ('terzi', 'corap',    '{"yun": 1}',                  1, 0, 50),
 ('terzi', 'sapka',    '{"yun": 2}',                  2, 0, 50),
 ('terzi', 'gomlek',   '{"yun": 2}',                  2, 0, 50),
 ('terzi', 'salvar',   '{"yun": 3}',                  2, 0, 50),
 ('terzi', 'pantalon', '{"yun": 2, "deri": 1}',       3, 0, 50),
 ('terzi', 'ayakkabi', '{"deri": 2}',                 3, 0, 50),
 ('terzi', 'bot',      '{"deri": 4}',                 4, 0, 50),
 ('terzi', 'kaftan',   '{"yun": 5, "deri": 1}',       5, 0, 50),
 -- Sarraf: madenleri takıya çevirir (gümüş/altın/zümrüt)
 ('sarraf', 'yuzuk',     '{"gumus": 1}',              3, 0, 120),
 ('sarraf', 'kolye',     '{"altin": 1}',              3, 0, 120),
 ('sarraf', 'kupe',      '{"zumrut": 1}',             3, 0, 120),
 ('sarraf', 'taki_kemer','{"altin": 1, "zumrut": 1}', 3, 0, 120)
ON CONFLICT (meslek, urun_id) DO NOTHING;

-- Kasap: hayvandan çıkan but/eti porsiyonlar ve sucuk hâline getirir
-- Kesimde 'et' (inek/dana) ve 'but' (tavuk) zaten çıkar; kasap bunları işler.
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('et_porsiyon',  'Et Porsiyon',  '🍖', 'yiyecek', 1),
 ('tavuk_porsiyon','Tavuk Porsiyon','🍗','yiyecek', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO yemek_etkileri (item_id, karin, guc, zeka, karizma) VALUES
 ('et_porsiyon',   2, 2, 0, 0),
 ('tavuk_porsiyon', 1, 1, 0, 0)
ON CONFLICT (item_id) DO UPDATE SET karin = EXCLUDED.karin, guc = EXCLUDED.guc;

INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 ('kasap', 'et_porsiyon',   '{"et": 1}',   1, 60, 20),
 ('kasap', 'tavuk_porsiyon','{"but": 1}',  1, 60, 20)
ON CONFLICT (meslek, urun_id) DO NOTHING;


-- Çiftçi ve balıkçı artık meslek değil; bu mesleği seçmiş oyuncuların
-- mesleği temizlenir ve ücretleri iade edilmez (kayıt amacıyla not düşülür).
UPDATE players SET meslek = NULL WHERE meslek IN ('ciftci','balikci');
DELETE FROM game_config WHERE key IN ('meslek_ciftci_guc','meslek_ciftci_ucret',
                                      'meslek_balikci_guc','meslek_balikci_ucret');

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM uretim_tarifleri;
  RAISE NOTICE 'schema_v40: meslekler ve atölye hazır — tarif=%', n;
END $$;
