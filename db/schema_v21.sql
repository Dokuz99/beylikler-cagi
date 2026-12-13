-- BEYLİKLER ÇAĞI - Çadır deposu, envanter işlemleri ve satış sınırları
-- Çadır kurulunca 5000 birimlik depo açılır. Satışta fiyat 1-20 akçe arasıdır.

-- Depo: çadırın kurulduğu yere bağlı, 5000 birim kapasiteli
CREATE TABLE IF NOT EXISTS depo (
  id         SERIAL PRIMARY KEY,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  beylik_id  INT NOT NULL REFERENCES beyliks(id),
  item_id    TEXT NOT NULL REFERENCES items(id),
  adet       NUMERIC(10,2) NOT NULL CHECK (adet > 0),
  UNIQUE (player_id, item_id)
);

-- Çadır kaydı: hangi beyliğe kuruldu
CREATE TABLE IF NOT EXISTS cadirlar (
  id         SERIAL PRIMARY KEY,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  beylik_id  INT NOT NULL REFERENCES beyliks(id),
  kuruldu    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (player_id)
);

-- Ayarlar
INSERT INTO game_config (key, value, note) VALUES
 ('cadir_depo_kapasite', '5000', 'Çadır kurulunca açılan depo kapasitesi (birim)'),
 ('satis_min_fiyat',     '1',    'Satışta en düşük birim fiyat (akçe)'),
 ('satis_max_fiyat',     '20',   'Satışta en yüksek birim fiyat (akçe)'),
 ('envanter_limit',      '200',  'Oyuncunun taşıyabildiği toplam birim')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

DO $$
BEGIN
  RAISE NOTICE 'schema_v21: çadır deposu (5000 birim) ve satış sınırı (1-20 akçe) hazır';
END $$;
