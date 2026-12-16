-- BEYLİKLER ÇAĞI · schema_v74
-- NÖBETÇİLER: haydutluğa karşı şehri koruyan askerler.
-- Her nöbetçi +5 savunma ve +5 saldırı verir. Süresi dolunca sayılmaz.
-- SUR haydutlukta kullanılmaz; sur yalnızca savaş ve kuşatma içindir.

-- 1) Nöbetçi kaydı: hiçbir yerde tutulmuyordu, artık tutuluyor
CREATE TABLE IF NOT EXISTS nobetciler (
  id         BIGSERIAL PRIMARY KEY,
  beylik_id  INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  adet       INT NOT NULL DEFAULT 0,       -- kaç nöbetçi
  saldiri    INT NOT NULL DEFAULT 5,       -- nöbetçi başına saldırı katkısı
  savunma    INT NOT NULL DEFAULT 5,       -- nöbetçi başına savunma katkısı
  basladi    TIMESTAMPTZ NOT NULL DEFAULT now(),
  bitis      TIMESTAMPTZ NOT NULL          -- süre dolunca sayılmaz
);
CREATE INDEX IF NOT EXISTS idx_nobetciler_beylik
  ON nobetciler (beylik_id, bitis);

-- 2) Nöbetçi katkı ayarları
INSERT INTO game_config (key, value, note) VALUES
 ('nobetci_savunma', '5', 'Nobetci basina savunma katkisi'),
 ('nobetci_saldiri', '5', 'Nobetci basina saldiri katkisi')
ON CONFLICT (key) DO NOTHING;

-- 3) Ayarların sayı olarak okunması: value jsonb, sayı olarak saklanır
UPDATE game_config SET value = '5'::jsonb
 WHERE key IN ('nobetci_savunma', 'nobetci_saldiri');

DO $$
DECLARE t INT; n INT; s INT;
BEGIN
  SELECT COUNT(*) INTO t FROM information_schema.tables
   WHERE table_name = 'nobetciler';
  SELECT COUNT(*) INTO n FROM nobetciler WHERE bitis > now();
  SELECT COUNT(*) INTO s FROM beyliks WHERE COALESCE(sur,0) > 0;
  RAISE NOTICE 'schema_v74: nobetciler tablosu=%, aktif nobetci kaydi=%, surlu beylik=%', t, n, s;
END $$;
