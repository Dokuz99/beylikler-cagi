-- BEYLİKLER ÇAĞI · schema_v72
-- SOPA artık bir silah: giyildiğinde saldırı verir.
-- Marangozun odundan yaptığı sopa, en basit yakın dövüş aletidir.

-- 1) Sopa ürünü katalogda olsun (marangoz üretir, kategori 'parca')
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('sopa', 'Sopa', '🪵', 'parca', 1)
ON CONFLICT (id) DO NOTHING;

-- 2) Savaş listesine ekle: düşük saldırı, savunma yok
INSERT INTO savas_silahlari (item_id, saldiri, savunma, tur, aciklama) VALUES
 ('sopa', 3, 0, 'saldiri', 'Basit yakın dövüş sopası: düşük hasar')
ON CONFLICT (item_id) DO UPDATE
  SET saldiri = EXCLUDED.saldiri, savunma = EXCLUDED.savunma,
      tur = EXCLUDED.tur, aciklama = EXCLUDED.aciklama;

-- 3) Giyilebilir olsun: 'giyilebilir' sütunu olan kurulumlarda işaretlenir
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_name = 'items' AND column_name = 'giyilebilir') THEN
    UPDATE items SET giyilebilir = TRUE WHERE id = 'sopa';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_name = 'items' AND column_name = 'slot') THEN
    UPDATE items SET slot = 'el' WHERE id = 'sopa';
  END IF;
END $$;

-- 4) Marangoz tarifi: 1 odun (kereste kaldırıldı)
INSERT INTO uretim_tarifleri (meslek, urun_id, malzeme, sure_gun, gerek_guc, gerek_zeka) VALUES
 ('marangoz', 'sopa', '{"odun": 1}', 1, 40, 60)
ON CONFLICT (meslek, urun_id) DO UPDATE
  SET malzeme = EXCLUDED.malzeme, sure_gun = EXCLUDED.sure_gun,
      gerek_guc = EXCLUDED.gerek_guc, gerek_zeka = EXCLUDED.gerek_zeka;

DO $$
DECLARE s INT; sal INT;
BEGIN
  SELECT COUNT(*) INTO s   FROM items            WHERE id = 'sopa';
  SELECT saldiri INTO sal  FROM savas_silahlari  WHERE item_id = 'sopa';
  RAISE NOTICE 'schema_v72: katalogda sopa=%, saldırı değeri=%', s, COALESCE(sal, -1);
END $$;
