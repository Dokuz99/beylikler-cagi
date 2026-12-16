-- BEYLİKLER ÇAĞI · schema_v78
-- SANCAKBEYİ görevi OYUNDAN KALDIRILIR.
-- Yetkileri beyerlbeyine aktarılır: savaş, nöbet, sur.
-- (Defterdar da önceden beylerbeyinden 'ilan' yetkisini almıştı.)

-- 1) Sancakbeyi görevli olan oyuncuların görevi kapatılır
UPDATE offices SET aktif = FALSE WHERE gorev = 'sancakbeyi';

-- 2) Sancakbeyi yetkileri silinir
DELETE FROM gorev_yetkileri WHERE gorev = 'sancakbeyi';

-- 3) Beylerbeyine savaş, nöbet ve sur yetkisi verilir
INSERT INTO gorev_yetkileri (gorev, islem, aciklama) VALUES
 ('beylerbeyi', 'savas', 'Savas islerini yurutur'),
 ('beylerbeyi', 'nobet', 'Nobetci ilani verir'),
 ('beylerbeyi', 'sur',   'Sur insasi onerir (bey onaylar)')
ON CONFLICT (gorev, islem) DO UPDATE SET aciklama = EXCLUDED.aciklama;

DO $$
DECLARE sb INT; bb INT;
BEGIN
  SELECT COUNT(*) INTO sb FROM offices WHERE gorev='sancakbeyi' AND aktif=TRUE;
  SELECT COUNT(*) INTO bb FROM gorev_yetkileri WHERE gorev='beylerbeyi';
  RAISE NOTICE 'schema_v78: aktif sancakbeyi=%, beylerbeyi yetkisi=%', sb, bb;
END $$;
