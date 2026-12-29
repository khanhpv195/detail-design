#!/usr/bin/env python3
"""Tạo SQL khôi phục một dự án đã xoá từ bảng deleted_projects.

Đầu vào: tệp .sql do D1 export, hoặc tệp .json chứa một dòng deleted_projects
(hay mảng các dòng đó, hoặc kết quả wrangler d1 execute --json).
Đầu ra: tệp SQL mới. Script không tự ghi vào D1.
Xem docs/restore-deleted-project.md.
"""
import argparse
import json
import os
import sqlite3
import sys


def ident(s):
    return '"' + str(s).replace('"', '""') + '"'


def literal(v):
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "1" if v else "0"
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, str):
        return "'" + v.replace("'", "''") + "'"
    raise ValueError("Kiểu dữ liệu không hỗ trợ: " + type(v).__name__)


def load_rows(path):
    if path.endswith(".sql"):
        c = sqlite3.connect(":memory:")
        c.row_factory = sqlite3.Row
        with open(path, encoding="utf-8") as f:
            c.executescript(f.read())
        rows = [dict(r) for r in c.execute("SELECT * FROM deleted_projects ORDER BY deleted_at DESC")]
        c.close()
        return rows
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    if isinstance(data, dict):
        if "results" in data:
            data = data["results"]
        elif "result" in data:
            data = data["result"]
        else:
            data = [data]
    rows = []
    for item in data:
        if isinstance(item, dict) and "results" in item:
            rows.extend(item["results"])
        else:
            rows.append(item)
    return rows


def restore_sql(row):
    snap = json.loads(row["snapshot_json"])
    if snap.get("format") != 1:
        raise ValueError("Định dạng bản sao không được hỗ trợ")
    tables = snap["tables"]
    order = snap.get("order") or list(tables)
    if set(order) != set(tables):
        raise ValueError("Danh sách bảng trong bản sao không hợp lệ")
    out = [
        "-- Khôi phục dự án từ bản sao " + row["id"].replace("\n", " "),
        "-- Thực thi toàn bộ tệp trong một lần. Nếu trùng dữ liệu, không bỏ qua lỗi.",
    ]
    for table in order:
        for item in tables[table]:
            cols = list(item)
            out.append(
                "INSERT INTO " + ident(table) + " (" + ", ".join(ident(c) for c in cols) + ") VALUES ("
                + ", ".join(literal(item[c]) for c in cols) + ");"
            )
    detail = json.dumps({"project_id": row["project_id"], "name": row["name"], "deleted_project_id": row["id"]}, ensure_ascii=False)
    out.append(
        "INSERT INTO events (design_id, type, detail, created_at) VALUES (NULL, 'project_restored_from_snapshot', "
        + literal(detail) + ", strftime('%Y-%m-%dT%H:%M:%fZ','now'));"
    )
    return "\n".join(out) + "\n"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input", help="Tệp export D1 (.sql) hoặc JSON")
    ap.add_argument("--id", help="id của dòng deleted_projects")
    ap.add_argument("--list", action="store_true", help="Liệt kê các bản sao")
    ap.add_argument("-o", "--output", help="Tệp SQL khôi phục")
    a = ap.parse_args()
    rows = load_rows(a.input)
    if a.list:
        for r in rows:
            print(r["id"], r["deleted_at"], r["project_id"], r["name"], sep="\t")
        return
    if not a.id or not a.output:
        ap.error("cần --id và --output, hoặc dùng --list")
    found = [r for r in rows if r.get("id") == a.id]
    if len(found) != 1:
        sys.exit("Không tìm thấy bản sao " + a.id)
    sql = restore_sql(found[0])
    fd = os.open(a.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(sql)
    print("Đã tạo " + a.output)


if __name__ == "__main__":
    main()
