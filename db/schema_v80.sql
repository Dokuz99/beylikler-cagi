-- BEYLİKLER ÇAĞI · schema_v80
-- TEŞHİS: sur inşasında taş düşüyor mu, depoda taş var mı?
-- Sonuç deploy logunda "schema_v80:" satırı olarak görünür.

DO $$
DECLARE
  env_tas   NUMERIC := 0;   -- beylik_envanter'deki taş (depo)
  rez_tas   NUMERIC := 0;   -- kaynaklar'daki taş rezervi (kazılabilir)
  sur_ayar  TEXT;
  isci_ayar TEXT;
  tas_ayar  TEXT;
  t         INT := 0;
BEGIN
  -- Depoda taş
  SELECT COALESCE(SUM(qty), 0) INTO env_tas
    FROM beylik_envanter WHERE item_id = 'tas';

  -- Maden rezervi (kazanılabilir taş)
  SELECT COALESCE(SUM(rezerv), 0) INTO rez_tas
    FROM kaynaklar WHERE tip = 'maden' AND urun_id = 'tas';

  -- Ayarlar
  SELECT value INTO sur_ayar  FROM game_config WHERE key = 'sur_savunma';
  SELECT value INTO isci_ayar FROM game_config WHERE key = 'sur_iscileri';
  SELECT value INTO tas_ayar  FROM game_config WHERE key = 'sur_tas';

  -- Sur ilanı var mı
  SELECT COUNT(*) INTO t FROM ilanlar WHERE tip = 'sur' OR is_turu = 'sur';

  RAISE NOTICE 'schema_v80: DEPODA TAS=%, REZERVDE TAS=%, sur_iscileri=%, sur_tas=%, sur_savunma=%, sur_ilani=%',
    env_tas, rez_tas, COALESCE(isci_ayar,'yok'), COALESCE(tas_ayar,'yok'),
    COALESCE(sur_ayar,'yok'), t;

  -- Depoda taş yoksa ekle: her beyliğe 600 taş (sur için 500 gerekiyor)
  IF env_tas = 0 THEN
    INSERT INTO beylik_envanter (beylik_id, item_id, qty)
    SELECT b.id, 'tas', 600 FROM beyliks b
     WHERE NOT EXISTS (
       SELECT 1 FROM beylik_envanter be
        WHERE be.beylik_id = b.id AND be.item_id = 'tas');
    RAISE NOTICE 'schema_v80: depoda tas yoktu, her beyliğe 600 tas eklendi';
  ELSE
    RAISE NOTICE 'schema_v80: depoda tas vardi, dokunulmadi';
  END IF;
END $$;
