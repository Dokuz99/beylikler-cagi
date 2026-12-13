-- BEYLİKLER ÇAĞI - Pazar beyliğe kapalı; ticaret yolları için altyapı
-- Pazar şimdilik yalnızca kendi beyliğinde çalışır. Beylikler arası ticaret
-- ancak ticaret yolu açıldığında mümkün olacak; o gün pazar_ortak ayarı
-- ve ticaret_yollari tablosu kullanılacak.

CREATE TABLE IF NOT EXISTS ticaret_yollari (
  id          SERIAL PRIMARY KEY,
  beylik_a    INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  beylik_b    INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  acik        BOOLEAN NOT NULL DEFAULT FALSE,
  guvenlik    INT NOT NULL DEFAULT 100,   -- 0-200 arası; düşerse yol riskli olur
  vergi       INT NOT NULL DEFAULT 10,    -- taşınan malın yüzdesi kadar vergi
  acilis      TIMESTAMPTZ,
  CHECK (beylik_a < beylik_b)
);

-- Komşuluklar: yollar kurulmadan önce kapalı durur
INSERT INTO ticaret_yollari (beylik_a, beylik_b)
SELECT a.id, b.id
FROM beyliks a JOIN beyliks b ON a.id < b.id
ON CONFLICT DO NOTHING;

-- Ayar: pazar ortak mı? Şimdilik kapalı.
UPDATE game_config SET value = 'false' WHERE key = 'pazar_ortak';
INSERT INTO game_config (key, value, note) VALUES
 ('pazar_ortak', 'false', 'Pazar tüm beyliklere açık mı (ticaret yolu açılana kadar kapalı)'),
 ('ticaret_yolu_gerekli', 'true', 'Beylikler arası ticaret için açık yol gerekir mi'),
 ('yol_guvenlik_esik', '50', 'Bu güvenliğin altındaki yolda mal kaybolabilir'),
 ('yol_vergi', '10', 'Ticaret yolundan geçen malın yüzde kaçı vergi')
ON CONFLICT (key) DO NOTHING;
