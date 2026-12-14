-- BEYLİKLER ÇAĞI - Ağıl işlem süreleri ve yün verimi
-- Kesim, süt sağma ve kırpma 30 dakika; yumurta toplama 10 dakika sürer.
-- Yün: 2 günde bir tam 5, 1 günde 2 adet. Miktarlar Güç'e göre ölçeklenir.

INSERT INTO game_config (key, value, note) VALUES
 ('kesim_dk',            '30',  'Hayvan kesme süresi (dakika)'),
 ('sut_dk',              '30',  'Süt sağma süresi (dakika)'),
 ('kirpma_dk',           '30',  'Kırpma (yün) süresi (dakika)'),
 ('yumurta_dk',          '10',  'Yumurta toplama süresi (dakika)'),
 ('yun_2gun',            '5',   'Koyun 2 günde kırpılırsa çıkan yün'),
 ('yun_1gun',            '2',   'Koyun 1 günde kırpılırsa çıkan yün'),
 ('guc_orani_min',       '0.5', 'Güç ölçeğinin alt sınırı'),
 ('guc_orani_max',       '1.5', 'Güç ölçeğinin üst sınırı'),
 ('sut_koyun_miktar',    '4',   'Koyun sağımında çıkan süt (litre)'),
 ('sut_inek_miktar',     '6',   'İnek sağımında çıkan süt (litre)'),
 ('yumurta_tavuk_miktar','2',   'Bir tavuktan toplanan yumurta')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

DO $$
BEGIN
  RAISE NOTICE 'schema_v25: ağıl süreleri hazır (kesim/süt/kırpma 30 dk, yumurta 10 dk)';
END $$;
