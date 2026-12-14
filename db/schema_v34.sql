-- BEYLİKLER ÇAĞI - Admin paneli
-- Yönetici işaretli oyuncular: oyun ayarları, oyuncu düzenleme, duyuru,
-- beylik hazinesi ve seçim yönetimi.

ALTER TABLE players ADD COLUMN IF NOT EXISTS admin BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_players_admin ON players (admin) WHERE admin = TRUE;

-- Admin işlem kaydı: kim, ne zaman, ne yaptı
CREATE TABLE IF NOT EXISTS admin_log (
  id         BIGSERIAL PRIMARY KEY,
  player_id  INT REFERENCES players(id) ON DELETE SET NULL,
  islem      TEXT NOT NULL,
  ayrinti    JSONB,
  at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_log ON admin_log (at DESC);

-- Admin panelinden yönetilebilen oyun ayarları
INSERT INTO game_config (key, value, note) VALUES
 ('baslangic_akce',       '1000', 'Yeni oyuncunun başlangıç akçesi'),
 ('baslangic_ekmek',      '2',    'Yeni oyuncuya verilen ekmek'),
 ('envanter_limit',       '250',  'Oyuncu envanteri ağırlık sınırı'),
 ('cadir_depo_kapasite',  '5000', 'Çadır deposu kapasitesi'),
 ('tarla_limit',          '2',    'Bir oyuncunun alabileceği en fazla tarla'),
 ('agil_limit',           '1',    'Bir oyuncunun alabileceği en fazla ağıl'),
 ('is_gunu_saat',         '1',    'Kaç saatte bir iş günü geçer'),
 ('secim_sure_saat',      '360',  'Adaylık süresi (saat) - 15 gün'),
 ('secim_katilim_akce',   '500',  'Seçime katılım ücreti'),
 ('secim_ozellik_sinir',  '250',  'Aday olmak için gereken özellik'),
 ('pazar_ortak',          'false','Pazar bütün beyliklere açık mı')
ON CONFLICT (key) DO NOTHING;

-- İlk admin: ADMIN_USER adlı oyuncu varsa onu yönetici yap
DO $$
DECLARE hedef TEXT := current_setting('beylikler.admin_user', TRUE);
BEGIN
  IF hedef IS NOT NULL AND hedef <> '' THEN
    UPDATE players SET admin = TRUE WHERE lower(username) = lower(hedef);
  END IF;
  RAISE NOTICE 'schema_v34: admin paneli hazır (players.admin, admin_log, game_config)';
END $$;
