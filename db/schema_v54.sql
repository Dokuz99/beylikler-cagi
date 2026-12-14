-- BEYLİKLER ÇAĞI - Balık tutma: olta ve sandal
-- Olta ile 1-2 balık, sandal ile 4-5 balık tutulur.
-- Sandal (kayık) küreksiz çalışmaz: kayık varsa kürek de gerekir.

INSERT INTO game_config (key, value, note) VALUES
 ('balik_olta_min',   '1', 'Oltayla tutulan en az balık'),
 ('balik_olta_max',   '2', 'Oltayla tutulan en çok balık'),
 ('balik_sandal_min', '4', 'Sandalla tutulan en az balık'),
 ('balik_sandal_max', '5', 'Sandalla tutulan en çok balık')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

-- Sandal ve kürek katalogda olsun
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('kayik', 'Sandal', '🛶', 'esya', 20),
 ('kurek', 'Kürek',  '🥄', 'alet',  3)
ON CONFLICT (id) DO NOTHING;

UPDATE items SET ad = 'Sandal' WHERE id = 'kayik';

DO $$
DECLARE a TEXT; b TEXT;
BEGIN
  SELECT value::text INTO a FROM game_config WHERE key='balik_olta_max';
  SELECT value::text INTO b FROM game_config WHERE key='balik_sandal_max';
  RAISE NOTICE 'schema_v54: balık düzeni — olta en çok %, sandal en çok %', a, b;
END $$;
