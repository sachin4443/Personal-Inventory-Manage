-- AI HD: a product photo made sharper by an AI image model; the photo it replaced is kept ("replaced") so it can be put back
ALTER TABLE files DROP CONSTRAINT IF EXISTS files_kind_check;
ALTER TABLE files ADD CONSTRAINT files_kind_check CHECK (kind IN ('photo','bill','doc','original','replaced'));
