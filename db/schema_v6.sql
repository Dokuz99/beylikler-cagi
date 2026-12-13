-- BEYLİKLER ÇAĞI - Seyahat, konaklama ve bulunduğun beylik
-- Oyuncu artık bir beyliğe bağlı ama başka bir beyliğin içinde olabilir.

ALTER TABLE players ADD COLUMN IF NOT EXISTS bulundugu_beylik INT REFERENCES beyliks(id);
ALTER TABLE players ADD COLUMN IF NOT EXISTS seyahat_bitis TIMESTAMPTZ;
ALTER TABLE players ADD COLUMN IF NOT EXISTS seyahat_hedef INT REFERENCES beyliks(id);

-- Başlangıçta herkes kendi beyliğinde
UPDATE players SET bulundugu_beylik = beylik_id WHERE bulundugu_beylik IS NULL;

-- Konaklama kayıtları: kendi konutu olmayan beyliğe giden herkes handa kalır
CREATE TABLE IF NOT EXISTS konaklamalar (
  id          BIGSERIAL PRIMARY KEY,
  player_id   INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  beylik_id   INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  giris       TIMESTAMPTZ NOT NULL DEFAULT now(),
  cikis       TIMESTAMPTZ,
  ucret       INT NOT NULL DEFAULT 0
);

INSERT INTO game_config (key, value, note) VALUES
 ('seyahat_sure_saat', '1',  'Bir beyliğe gitmek kaç saat sürer'),
 ('seyahat_ucret',     '0',  'Seyahat ücreti (0 = bedava)'),
 ('han_ucret',         '2',  'Kendi konutun olmayan beyliğe gidince ödenen han ücreti (akçe)'),
 ('han_ucret_bir_kez', 'true','Han ücreti her girişte bir kez mi alınır')
ON CONFLICT (key) DO NOTHING;
