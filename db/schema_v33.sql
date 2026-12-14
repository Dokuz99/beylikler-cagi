-- BEYLİKLER ÇAĞI - Seçim sistemi: aday grupları, divan, oylar
-- Hanedan 15 günde bir seçimle değişir. Adaylar 5 kişilik grup kurar,
-- kişi başı 500 akçe öder ve tüm özellikleri 250 olmalıdır.
-- Kazanan grubun 5 üyesi divandaki görevleri paylaşır.

CREATE TABLE IF NOT EXISTS secimler (
  id            BIGSERIAL PRIMARY KEY,
  beylik_id     INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  donem         INT NOT NULL,                    -- kaçıncı dönem (1, 2, 3...)
  baslangic     TIMESTAMPTZ NOT NULL DEFAULT now(),
  bitis         TIMESTAMPTZ NOT NULL,            -- oylama kapanışı
  durum         TEXT NOT NULL DEFAULT 'adaylik'
                CHECK (durum IN ('adaylik','oylama','bitti','iptal')),
  kazanan_grup  BIGINT,
  vergi_oran    INT NOT NULL DEFAULT 5           -- seçim anındaki oran (kayıt için)
);
CREATE INDEX IF NOT EXISTS idx_secimler_beylik ON secimler (beylik_id, durum);

CREATE TABLE IF NOT EXISTS secim_gruplari (
  id          BIGSERIAL PRIMARY KEY,
  secim_id    BIGINT NOT NULL REFERENCES secimler(id) ON DELETE CASCADE,
  ad          TEXT NOT NULL,                     -- grup adı
  kurucu_id   INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  katilim_odedi NUMERIC(12,2) NOT NULL DEFAULT 0, -- toplam ödenen akçe
  at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_gruplar_secim ON secim_gruplari (secim_id);

-- Grup üyeleri: en fazla 5 kişi, her görev bir kişiye
CREATE TABLE IF NOT EXISTS secim_uyeleri (
  id          BIGSERIAL PRIMARY KEY,
  grup_id     BIGINT NOT NULL REFERENCES secim_gruplari(id) ON DELETE CASCADE,
  player_id   INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  gorev       TEXT NOT NULL CHECK (gorev IN
              ('bey','sancakbeyi','kadi','beylerbeyi','defterdar')),
  odeme       NUMERIC(12,2) NOT NULL DEFAULT 500,
  UNIQUE (grup_id, player_id),
  UNIQUE (grup_id, gorev)
);

-- Oylar: her oyuncu bir gruba bir kez oy verir
CREATE TABLE IF NOT EXISTS secim_oylari (
  id          BIGSERIAL PRIMARY KEY,
  secim_id    BIGINT NOT NULL REFERENCES secimler(id) ON DELETE CASCADE,
  grup_id     BIGINT NOT NULL REFERENCES secim_gruplari(id) ON DELETE CASCADE,
  player_id   INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (secim_id, player_id)
);

-- Divan: seçimle gelen görevliler
CREATE TABLE IF NOT EXISTS offices (
  id          BIGSERIAL PRIMARY KEY,
  beylik_id   INT NOT NULL REFERENCES beyliks(id) ON DELETE CASCADE,
  player_id   INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  gorev       TEXT NOT NULL CHECK (gorev IN
              ('bey','sancakbeyi','kadi','beylerbeyi','defterdar')),
  secim_id    BIGINT REFERENCES secimler(id) ON DELETE SET NULL,
  aktif       BOOLEAN NOT NULL DEFAULT TRUE,
  baslangic   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_offices_beylik ON offices (beylik_id, aktif);

-- Divan görevlileri beyliği yönetebilsin (merkez.yetkiliMi bu tabloyu okur)
INSERT INTO game_config (key, value) VALUES
 ('secim_sure_saat',    '360'),   -- adaylık + oylama süresi (15 gün x 24 saat)
 ('secim_katilim_akce', '500'),   -- kişi başı katılım ücreti
 ('secim_ozellik_sinir','250'),   -- tüm özelliklerin olması gereken değer
 ('secim_grup_buyukluk','5')      -- bir grupta kaç kişi
ON CONFLICT (key) DO NOTHING;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM beyliks;
  RAISE NOTICE 'schema_v33: seçim sistemi hazır — beylik=%', n;
END $$;
