-- BEYLİKLER ÇAĞI - Pazar ve beylik envanterini boşalt
-- Beylikler artık pazara ürün koymaz; pazar yalnızca oyuncu satışlarıyla dolar.
-- Beylik envanterindeki aletler de temizlenir; aletler iş ilanıyla ödünç verilir.

-- 1) Beyliklerin pazara koyduğu ilanları sil (oyuncu satışlarına dokunulmaz)
-- NOT: Bu temizlik bir kez yapılır; şema artık yalnızca ilk uygulamada
-- çalıştığı için oyuncuların işleri ve üretimleri silinmez.
DELETE FROM pazar WHERE satici = 'beylik';

-- 2) Beylik envanterini boşalt (kazma, balta ve varsa diğer ürünler)
DELETE FROM beylik_envanter;

-- 3) Kalan sayıları raporla
DO $$
DECLARE pz INT; be INT; oyuncu INT;
BEGIN
  SELECT COUNT(*) INTO pz FROM pazar WHERE satici = 'beylik';
  SELECT COUNT(*) INTO be FROM beylik_envanter;
  SELECT COUNT(*) INTO oyuncu FROM pazar WHERE satici = 'oyuncu';
  RAISE NOTICE 'schema_v37: pazar boşaltıldı — beylik ilanı=%, beylik envanteri=%, oyuncu ilanı=%',
    pz, be, oyuncu;
END $$;
