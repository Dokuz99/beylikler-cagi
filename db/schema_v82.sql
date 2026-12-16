-- BEYLİKLER ÇAĞI · schema_v82
-- OYUN GÜNÜ 6 SAAT olur. Admin panelinden değiştirilebilir.
-- is_gunu_saat = bir iş gününün kaç gerçek saat sürdüğü.

UPDATE game_config SET value = '6'::jsonb WHERE key = 'is_gunu_saat';

INSERT INTO game_config (key, value, note) VALUES
 ('is_gunu_saat', '6', 'Bir iş günü kaç gerçek saat sürer (oyun günü)')
ON CONFLICT (key) DO UPDATE SET value = '6'::jsonb;

DO $$
DECLARE v TEXT;
BEGIN
  SELECT value INTO v FROM game_config WHERE key = 'is_gunu_saat';
  RAISE NOTICE 'schema_v82: oyun gunu = % saat', COALESCE(v, 'YOK');
END $$;
