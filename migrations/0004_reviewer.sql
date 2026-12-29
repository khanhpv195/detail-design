-- Người duyệt hiện tại của design (24/12/2026, tính năng sửa người duyệt).
-- Rỗng = chưa từng đổi qua tính năng này, dùng reviewer trong nội dung (draft/version) như trước.
ALTER TABLE designs ADD COLUMN reviewer TEXT NOT NULL DEFAULT '';
