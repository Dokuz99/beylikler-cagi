-- BEYLİKLER ÇAĞI - Ağıl: tek çeşit hayvan, çeşit değiştirme, tavuk kesimi
-- Ağılda yalnızca alınan hayvan çeşidi görünür; diğerleri ekranda çıkmaz.
-- Çeşidi değiştirmek 50 akçedir ve ağıl boşken yapılabilir.
-- Tavuk da kesilir; 500 gram (0.5 kg) but verir.

-- But ürünü (tavuk kesiminden çıkar)
INSERT INTO items (id, ad, simge, kategori, agirlik) VALUES
 ('but', 'Tavuk Butu', '🍗', 'yiyecek', 1)
ON CONFLICT (id) DO NOTHING;

INSERT INTO yemek_etkileri (item_id, karin, guc, zeka, karizma) VALUES
 ('but', 1, 1, 0, 0)
ON CONFLICT (item_id) DO UPDATE
  SET karin = EXCLUDED.karin, guc = EXCLUDED.guc,
      zeka = EXCLUDED.zeka, karizma = EXCLUDED.karizma;

INSERT INTO game_config (key, value, note) VALUES
 ('cesit_degistir_ucret', '50',    'Ağılda hayvan çeşidini değiştirme ücreti (akçe)'),
 ('tavuk_but_kg',          '0.5',   'Tavuk kesilince çıkan but (kg)'),
 ('tavuk_kesilebilir',     'true',  'Tavuk kesilebilir mi')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

DO $$
BEGIN
  RAISE NOTICE 'schema_v30: ağıl tek çeşit, çeşit değiştirme (50 akçe), tavuk butu (0.5 kg) hazır';
END $$;
