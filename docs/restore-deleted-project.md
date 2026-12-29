# Khôi phục dự án đã xoá

> Only the maintainer may access or restore production data (--remote). Developers must use --local only.

Khi Phạm Văn Khánh xoá một dự án, Worker lưu toàn bộ dữ liệu vào deleted_projects rồi mới xoá, trong cùng một batch D1. Nếu một bước lỗi, toàn bộ batch bị huỷ. Chưa có giao diện khôi phục.

Bản sao chứa cả webhook Lark của dự án. Không chia sẻ tệp export hoặc SQL khôi phục.

## Các bước

1. Export D1 để lấy bản sao mới nhất và làm bản dự phòng:
   wrangler d1 export DB --remote --output backup.sql
2. Liệt kê các dự án đã xoá:
   python3 tools/restore-deleted-project.py backup.sql --list
3. Tạo SQL khôi phục:
   python3 tools/restore-deleted-project.py backup.sql --id <id-bản-sao> -o restore.sql
4. Kiểm tra tệp. Nếu đã có dự án khác trùng tên hoặc trùng id, xử lý xung đột trước. Không dùng INSERT OR REPLACE.
5. Chạy thử trên một bản D1 local của dữ liệu hiện tại:
   wrangler d1 execute DB --local --file restore.sql
6. Áp dụng lên D1 thật trong một lần:
   wrangler d1 execute DB --remote --file restore.sql
   Có thể dùng Cloudflare MCP để chạy nội dung tệp qua /d1/database/{id}/query.
7. Xoá các tệp tạm chứa dữ liệu nhạy cảm.

SQL chèn bảng cha trước bảng con: projects, project_aliases, user_stories, designs, rồi các bảng phụ thuộc. Trigger hiện có giữ nguyên liên kết. Bản ghi trong deleted_projects vẫn được giữ lại sau khi khôi phục.

## Khôi phục trực tiếp bằng SQL

Cũng có thể chèn từng bảng từ JSON. Chạy các câu lệnh theo đúng thứ tự trên, thay tên bảng và cột theo dữ liệu thực tế. Gửi tất cả câu lệnh trong cùng một yêu cầu để chúng chạy như một batch.

    INSERT INTO projects (id, name, description, owner, default_reviewer, lark_webhook_url, jira_url, goals, scope_in, scope_out, group_id, sort_order, story_counter, archived_at, created_by, created_at, updated_at)
    SELECT
      json_extract(j.value, '$.id'), json_extract(j.value, '$.name'),
      json_extract(j.value, '$.description'), json_extract(j.value, '$.owner'),
      json_extract(j.value, '$.default_reviewer'), json_extract(j.value, '$.lark_webhook_url'),
      json_extract(j.value, '$.jira_url'), json_extract(j.value, '$.goals'),
      json_extract(j.value, '$.scope_in'), json_extract(j.value, '$.scope_out'),
      json_extract(j.value, '$.group_id'), json_extract(j.value, '$.sort_order'),
      json_extract(j.value, '$.story_counter'), json_extract(j.value, '$.archived_at'),
      json_extract(j.value, '$.created_by'), json_extract(j.value, '$.created_at'),
      json_extract(j.value, '$.updated_at')
    FROM deleted_projects d, json_each(d.snapshot_json, '$.tables.projects') j
    WHERE d.id = '<id-bản-sao>';

Ví dụ cho một bảng con:

    INSERT INTO project_aliases (name, project_id)
    SELECT json_extract(j.value, '$.name'), json_extract(j.value, '$.project_id')
    FROM deleted_projects d, json_each(d.snapshot_json, '$.tables.project_aliases') j
    WHERE d.id = '<id-bản-sao>';
