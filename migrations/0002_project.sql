-- Thêm cột dự án cho designs (bản cũ để trống, người dùng chọn khi sửa)
ALTER TABLE designs ADD COLUMN project TEXT NOT NULL DEFAULT '';
