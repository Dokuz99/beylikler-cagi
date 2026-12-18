-- Beylik merkez agili: beylik basina hayvan stogu
CREATE TABLE IF NOT EXISTS beylik_agil (
  id         SERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  hayvan_turu TEXT NOT NULL,
  adet       INT NOT NULL DEFAULT 0,
  UNIQUE (beylik_id, hayvan_turu)
);

-- Beylik hayvan havuzu: merkez agilindan alinan hayvanlar buraya girer,
-- beylik merkezinden hayvan alan oyuncular buradan beslenir.
CREATE TABLE IF NOT EXISTS beylik_hayvan (
  id         SERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  tur        TEXT NOT NULL,
  adet       INT NOT NULL DEFAULT 0,
  UNIQUE (beylik_id, tur)
);
