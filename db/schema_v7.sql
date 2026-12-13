-- BEYLİKLER ÇAĞI - Konutlar: çadır, kerpiç, tahta, tuğla
-- Oyuncunun kendi konutu onu hangi beyliğe bağladığını belirler:
-- başka beyliğe giderse handa kalır ve ücret öder (varsayılan 2 akçe).

CREATE TABLE IF NOT EXISTS konutlar (
  id        SERIAL PRIMARY KEY,
  player_id INT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  tip       TEXT NOT NULL CHECK (tip IN ('cadir','kerpic','tahta','tugla')),
  beylik_id INT NOT NULL REFERENCES beyliks(id),
  kuruldu   TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('cadir_esya',  'Çadır',       '⛺','konut',100),
 ('kerpic_esya', 'Kerpiç Ev',   '🧱','konut',150),
 ('tahta_esya',  'Tahta Ev',    '🪵','konut',200),
 ('tugla_esya',  'Tuğla Ev',    '🏠','konut',250)
ON CONFLICT (id) DO NOTHING;

-- Başlangıç: kayıt olan herkese çadır eşyası envanterine verilir,
-- çadırı kurunca kendi beyliğinde konutu olur.
INSERT INTO game_config (key, value, note) VALUES
 ('konut_tipleri', '{
    "cadir":  {"ad":"Çadır",     "depo":200,  "ucret":0,    "esya":"cadir_esya", "koruma":1},
    "kerpic": {"ad":"Kerpiç Ev", "depo":600,  "ucret":800,  "esya":"kerpic_esya","koruma":5},
    "tahta":  {"ad":"Tahta Ev",  "depo":1200, "ucret":2000, "esya":"tahta_esya", "koruma":8},
    "tugla":  {"ad":"Tuğla Ev",  "depo":2500, "ucret":5000, "esya":"tugla_esya", "koruma":12}
  }', 'Konut tipleri: depo kapasitesi, ücret, eşya ve koruma puanı'),
 ('cadir_baslangic', '1', 'Her oyuncuya envanterinde verilen başlangıç çadırı')
ON CONFLICT (key) DO NOTHING;

-- Envanterde çadırı olmayan herkese bir çadır ver (eski oyuncular dahil)
INSERT INTO inventory (player_id, item_id, qty)
SELECT p.id, 'cadir_esya', 1
FROM players p
WHERE NOT EXISTS (SELECT 1 FROM inventory i
                   WHERE i.player_id = p.id AND i.item_id = 'cadir_esya')
  AND NOT EXISTS (SELECT 1 FROM konutlar k
                   WHERE k.player_id = p.id AND k.tip = 'cadir')
ON CONFLICT (player_id, item_id) DO NOTHING;
