-- BEYLİKLER ÇAĞI · schema_v77
-- DEFTERDAR: pazardan beylik adına alım.
--
-- NOT: Defterdarın alımı AYRI bir divan işlemi DEĞİLDİR.
-- Pazardaki "Beylik için" seçeneğini bey gibi tek adımda kullanır;
-- yetki kontrolü server/pazar.js içinde yapılır (taht sahibi ya da defterdar).
-- Bu dosyada tablo değişikliği yoktur; yalnızca kayıt amaçlıdır.

DO $$
DECLARE y INT;
BEGIN
  SELECT COUNT(*) INTO y FROM gorev_yetkileri
   WHERE gorev='defterdar' AND islem='pazaral';
  IF y > 0 THEN
    DELETE FROM gorev_yetkileri WHERE gorev='defterdar' AND islem='pazaral';
    RAISE NOTICE 'schema_v77: eski defterdar pazaral yetkisi kaldirildi';
  ELSE
    RAISE NOTICE 'schema_v77: degisiklik yok (pazar alimi divan islemi degil)';
  END IF;
END $$;
