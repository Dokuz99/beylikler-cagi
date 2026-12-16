-- BEYLIKLER CAGI - Urun basina satis fiyat sinirlari
-- Her satilabilir urunun kendi degeri vardir: en alt ve en ust fiyat.
-- Agirlik (deger olcusu) ile urunun kategorisi esastir.
-- Admin panelinden urun basina degistirilebilir.

CREATE TABLE IF NOT EXISTS urun_fiyat (
  item_id    TEXT PRIMARY KEY REFERENCES items(id) ON DELETE CASCADE,
  min_fiyat  INT NOT NULL DEFAULT 1,
  max_fiyat  INT NOT NULL DEFAULT 20,
  guncellendi TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (min_fiyat >= 1 AND max_fiyat >= min_fiyat)
);

-- Katalogdaki her urune kategori ve agirligina gore deger bicilir.
-- Kural: agirlik 0-1 -> 1-10 ; 2-3 -> 2-25 ; 4-6 -> 5-60 ; 7+ -> 10-120
-- Savas esyalari ve takilar degerli: alt siniri en az 5, ust siniri en az 40.
INSERT INTO urun_fiyat (item_id, min_fiyat, max_fiyat)
SELECT i.id,
       CASE
         WHEN i.kategori IN ('taki','savas') THEN 5
         WHEN i.agirlik <= 1  THEN 1
         WHEN i.agirlik <= 3  THEN 2
         WHEN i.agirlik <= 6  THEN 5
         ELSE 10
       END AS mn,
       CASE
         WHEN i.kategori IN ('taki','savas') THEN GREATEST(40, CEIL(i.agirlik * 12))
         WHEN i.agirlik <= 1  THEN 10
         WHEN i.agirlik <= 3  THEN 25
         WHEN i.agirlik <= 6  THEN 60
         ELSE 120
       END AS mx
  FROM items i
ON CONFLICT (item_id) DO NOTHING;

-- Ust sinir alt sinirdan kucuk kalmissa duzelt
UPDATE urun_fiyat SET max_fiyat = GREATEST(max_fiyat, min_fiyat);

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM urun_fiyat;
  RAISE NOTICE 'schema_v65: urun fiyat sinirlari hazir (urun=%)', n;
END $$;
