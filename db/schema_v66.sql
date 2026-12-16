-- BEYLİKLER ÇAĞI · schema_v66
-- Odun işinin YAN ÜRÜNÜ kereste olur.
-- Kereste = işlenmiş odun. Sopa, sepet, kayık ve kürek bundan yapılır,
-- yani odun keserken ara sıra kereste çıkması marangoz zincirini besler.
-- Üst sınır 2000 SABİTTİR ve yalnızca admin değiştirir.

-- 1) Rezerv üst sınırı her kaynakta 2000'e sabitlenir
ALTER TABLE kaynaklar ADD COLUMN IF NOT EXISTS yan_urun TEXT;
ALTER TABLE kaynaklar ADD COLUMN IF NOT EXISTS yan_oran INT;

UPDATE kaynaklar SET rezerv_max = 2000 WHERE rezerv_max IS DISTINCT FROM 2000;
UPDATE kaynaklar SET rezerv = 2000 WHERE rezerv > 2000;

-- 2) Odunun yan ürünü kereste: 3 işte 1 kez, çıkan odunun yarısı kadar
INSERT INTO game_config (key, value, aciklama) VALUES
  ('odun_yan_urun_oran', '3', 'Odun keserken kaç işte bir kereste çıkar (3 = 3 işte 1)'),
  ('odun_yan_urun',      'kereste', 'Odun işinin yan ürünü'),
  ('kumes_fiyat',        '0',  'Kümes fiyatı (0 = ağıl fiyatının yarısı)'),
  ('kumes_limit',        '1',  'Bir oyuncunun alabileceği en fazla kümes'),
  ('kumes_yenileme_ucret','50','Kümes yıkıldıktan sonra yenileme ücreti'),
  ('kumes_yenileme_hak', '0',  'Kümes yenileme hakkı (1 = hak var)')
ON CONFLICT (key) DO NOTHING;

UPDATE kaynaklar SET yan_urun = 'kereste', yan_oran = 3
 WHERE tip = 'orman' AND (yan_urun IS NULL OR yan_urun = '');

DO $$
DECLARE n INT; k INT;
BEGIN
  SELECT COUNT(*) INTO n FROM kaynaklar WHERE rezerv_max <> 2000;
  SELECT COUNT(*) INTO k FROM kaynaklar WHERE tip='orman' AND yan_urun='kereste';
  RAISE NOTICE 'schema_v66: üst sınır 2000 dışı kaynak=%, orman yan ürün=kereste olan=%', n, k;
END $$;
