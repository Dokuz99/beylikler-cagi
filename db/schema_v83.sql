-- Tarlaya ekme ve bicme sureleri icin yeni asamalar
ALTER TABLE tarlalar DROP CONSTRAINT IF EXISTS tarlalar_asama_check;
ALTER TABLE tarlalar ADD CONSTRAINT tarlalar_asama_check
  CHECK (asama IN ('bos','ekiliyor','ekili','olgun','biciliyor','toplandi'));
