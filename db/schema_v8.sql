-- BEYLİKLER ÇAĞI - Araç alanı: balık tutmada araç yoktur
-- Eski şemada arac_id zorunlu ve items tablosuna bağlıydı; balık tutmada 'el'
-- gibi katalogda olmayan bir değer yazılmaya çalışılıyor ve kısıt reddediyordu.
-- Bu dosya alanı serbest bırakır ve geçersiz kayıtları temizler.

ALTER TABLE calismalar ALTER COLUMN arac_id DROP NOT NULL;
ALTER TABLE calismalar DROP CONSTRAINT IF EXISTS calismalar_arac_id_fkey;
ALTER TABLE calismalar
  ADD CONSTRAINT calismalar_arac_id_fkey
  FOREIGN KEY (arac_id) REFERENCES items(id) ON DELETE SET NULL;

-- Katalogda olmayan eski araç değerlerini temizle
UPDATE calismalar SET arac_id = NULL
 WHERE arac_id IS NOT NULL
   AND arac_id NOT IN (SELECT id FROM items);

INSERT INTO game_config (key, value, note) VALUES
 ('balik_arac_gerekmez', 'true', 'Balık tutmada araç gerekmez (arac_id boş kalır)')
ON CONFLICT (key) DO NOTHING;
