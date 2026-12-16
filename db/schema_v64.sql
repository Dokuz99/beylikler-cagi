-- BEYLIKLER CAGI - Kadi makami: davalar, cezalar ve zindan
-- Kadi kararlari ANINDA uygulanir; bey onayina dusmez.
-- Herkes divan sayfasina girip davalari ve sonuclarini gorebilir.

-- 1) Davalar: bir oyuncunun digerini sikayeti
CREATE TABLE IF NOT EXISTS davalar (
  id          BIGSERIAL PRIMARY KEY,
  beylik_id   INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  sikayetci   INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  sanik       INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  konu        TEXT NOT NULL,
  aciklama    TEXT NOT NULL DEFAULT '',
  durum       TEXT NOT NULL DEFAULT 'bekliyor'
              CHECK (durum IN ('bekliyor','karar','kapandi')),
  karar       TEXT NOT NULL DEFAULT '',
  ceza_tur    TEXT,                      -- 'zindan' | 'akce' | 'beraat'
  ceza_deger  NUMERIC(10,2) NOT NULL DEFAULT 0,
  ceza_bitis  TIMESTAMPTZ,               -- zindan suresi
  kadi        INT REFERENCES players(id) ON DELETE SET NULL,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  karar_at    TIMESTAMPTZ,
  CHECK (sikayetci <> sanik)
);
CREATE INDEX IF NOT EXISTS idx_davalar_beylik ON davalar (beylik_id, durum, at DESC);
CREATE INDEX IF NOT EXISTS idx_davalar_sanik ON davalar (sanik, at DESC);

-- 2) Zindan: ceza suresi boyunca oyuncu bazi islemleri yapamaz
ALTER TABLE players ADD COLUMN IF NOT EXISTS zindan_bitis TIMESTAMPTZ;
ALTER TABLE players ADD COLUMN IF NOT EXISTS zindan_sebep TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_players_zindan ON players (zindan_bitis);

-- 3) Cezalar: kadinin verdigi cezaların listesi ve süresi
INSERT INTO game_config (key, value, note) VALUES
 ('zindan_min_gun', '1', 'Zindan cezasi en az (gun)'),
 ('zindan_max_gun', '3', 'Zindan cezasi en cok (gun)'),
 ('kadi_ceza_max',  '100', 'Kadininin verebilecegi en yuksek akce cezasi')
ON CONFLICT (key) DO NOTHING;

-- 4) Kadinin hangi beylikte gorevli oldugunu hizli bulmak icin
CREATE INDEX IF NOT EXISTS idx_offices_kadi ON offices (beylik_id, gorev) WHERE aktif = TRUE;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM information_schema.tables WHERE table_name = 'davalar';
  RAISE NOTICE 'schema_v64: kadi makami hazir (davalar=%)', n;
END $$;
