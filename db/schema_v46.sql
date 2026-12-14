-- BEYLİKLER ÇAĞI - Ağıl yenileme ücreti
-- İlk ağıl beyliğin belirlediği fiyattan alınır (varsayılan 500 akçe).
-- Yıkıp yeniden kurduğunda ise yalnızca yenileme ücreti ödenir (varsayılan 50 akçe).

INSERT INTO game_config (key, value, note) VALUES
 ('agil_yenileme_ucret', '50', 'Ağıl yıkıldıktan sonra yeniden kurma ücreti (akçe)')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, note = EXCLUDED.note;

DO $$
DECLARE v TEXT;
BEGIN
  SELECT value::text INTO v FROM game_config WHERE key='agil_yenileme_ucret';
  RAISE NOTICE 'schema_v46: ağıl yenileme ücreti hazır — değer=%', v;
END $$;
