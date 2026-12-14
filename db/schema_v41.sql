-- BEYLİKLER ÇAĞI - Şema sürüm kaydı
-- Her şema dosyası YALNIZCA BİR KEZ uygulanır. Böylece sunucu yeniden
-- başlatıldığında oyuncuların üretimleri, işleri ve envanteri bozulmaz.

CREATE TABLE IF NOT EXISTS schema_migrations (
  dosya      TEXT PRIMARY KEY,
  uygulandi  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Daha önce uygulanmış dosyaları kayda geçir ki bir daha çalışmasınlar.
INSERT INTO schema_migrations (dosya) VALUES
 ('schema.sql'), ('seed.sql'),
 ('schema_v2.sql'),  ('schema_v3.sql'),  ('schema_v4.sql'),  ('schema_v5.sql'),
 ('schema_v6.sql'),  ('schema_v7.sql'),  ('schema_v8.sql'),  ('schema_v9.sql'),
 ('schema_v10.sql'), ('schema_v11.sql'), ('schema_v12.sql'), ('schema_v13.sql'),
 ('schema_v14.sql'), ('schema_v15.sql'), ('schema_v16.sql'), ('schema_v17.sql'),
 ('schema_v18.sql'), ('schema_v19.sql'), ('schema_v20.sql'), ('schema_v21.sql'),
 ('schema_v22.sql'), ('schema_v23.sql'), ('schema_v24.sql'), ('schema_v25.sql'),
 ('schema_v26.sql'), ('schema_v27.sql'), ('schema_v28.sql'), ('schema_v29.sql'),
 ('schema_v30.sql'), ('schema_v31.sql'), ('schema_v32.sql'), ('schema_v33.sql'),
 ('schema_v34.sql'), ('schema_v35.sql'), ('schema_v36.sql'), ('schema_v37.sql'),
 ('schema_v38.sql'), ('schema_v39.sql'), ('schema_v40.sql'), ('schema_v41.sql')
ON CONFLICT (dosya) DO NOTHING;

DO $$
DECLARE n INT;
BEGIN
  SELECT COUNT(*) INTO n FROM schema_migrations;
  RAISE NOTICE 'schema_v41: şema kaydı kuruldu — kayıtlı dosya=%', n;
END $$;
