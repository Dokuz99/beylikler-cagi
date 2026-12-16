-- BEYLİKLER ÇAĞI · schema_v76
-- ARKADAŞLIK: Han sohbetinde kullanıcı adına tıklayınca
-- "arkadaş ekle" ve "şikâyet et" seçenekleri çıkar.

CREATE TABLE IF NOT EXISTS arkadaslar (
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  hedef_id   INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, hedef_id)
);
CREATE INDEX IF NOT EXISTS idx_arkadaslar ON arkadaslar (player_id);

DO $$
DECLARE t INT;
BEGIN
  SELECT COUNT(*) INTO t FROM information_schema.tables
   WHERE table_name = 'arkadaslar';
  RAISE NOTICE 'schema_v76: arkadaslar tablosu=%', t;
END $$;
