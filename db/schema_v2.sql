-- BEYLİKLER ÇAĞI - Oyuncular
CREATE TABLE IF NOT EXISTS players (
  id            SERIAL PRIMARY KEY,
  username      TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  beylik_id     INT NOT NULL REFERENCES beyliks(id),
  akce          BIGINT NOT NULL DEFAULT 1000 CHECK (akce >= 0),
  guc           INT NOT NULL DEFAULT 10 CHECK (guc BETWEEN 0 AND 250),
  zeka          INT NOT NULL DEFAULT 10 CHECK (zeka BETWEEN 0 AND 250),
  karizma       INT NOT NULL DEFAULT 10 CHECK (karizma BETWEEN 0 AND 250),
  satiety_today INT NOT NULL DEFAULT 0 CHECK (satiety_today BETWEEN 0 AND 3),
  meslek        TEXT,
  busy_until    TIMESTAMPTZ,
  busy_reason   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_players_beylik ON players (beylik_id);
