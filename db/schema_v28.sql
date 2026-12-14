-- BEYLİKLER ÇAĞI - Malzeme zorunluluğu ve gün sonu notları
-- Tarla: ekmek için tohum (buğday/mısır) çadırda olmalı, yoksa işlem yapılmaz.
-- Ağıl: kesim/kırpma için bıçak, süt için kova çadırda olmalı.
-- Yapılamayan işlerin nedeni gün sonu notlarına yazılır.

CREATE TABLE IF NOT EXISTS gun_notlari (
  id         BIGSERIAL PRIMARY KEY,
  player_id  INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  gun        DATE NOT NULL DEFAULT CURRENT_DATE,
  konu       TEXT NOT NULL,          -- 'tarla' | 'agil' | 'isci' | 'karin'
  mesaj      TEXT NOT NULL,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gun_notlari ON gun_notlari (player_id, gun DESC);

-- İlan kaydına iş türü ve ürün bilgisi (tarla: ekim/hasat + ürün, ağıl: iş türü)
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS is_turu TEXT;   -- 'ekim' | 'hasat' | 'sut' | 'kirpma' | 'kesim' | 'yumurta'
ALTER TABLE ilanlar ADD COLUMN IF NOT EXISTS hedef_urun TEXT;

-- Malzeme zorunluluğu ayarları
INSERT INTO game_config (key, value, note) VALUES
 ('ekim_tohum_zorunlu',    'true', 'Ekim için tohum çadırda olmalı'),
 ('agil_arac_zorunlu',     'true', 'Ağıl işleri için araç çadırda olmalı'),
 ('malzeme_not_yaz',       'true', 'Eksik malzeme nedeniyle yapılamayan işler gün sonu notuna yazılır')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

DO $$
BEGIN
  RAISE NOTICE 'schema_v28: malzeme zorunluluğu ve gün sonu notları hazır';
END $$;
