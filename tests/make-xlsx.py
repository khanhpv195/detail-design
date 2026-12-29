# Tạo XLSX nén với shared strings, giống tệp Excel xuất ra.
import sys, zipfile
from xml.sax.saxutils import escape

def make(path, priority):
    rows = [
        ["Tên story", "Là (vai trò)", "Tôi muốn (mục tiêu)", "Để (lợi ích)", "Tiêu chí chấp nhận", "Độ ưu tiên"],
        ["Story XLSX", "người dùng", "nhập dữ liệu", "tiết kiệm thời gian", "Lưu đúng", priority],
    ]
    shared = [c for r in rows for c in r]
    xmlrows = ""
    for i, r in enumerate(rows):
        xmlrows += '<row r="%d">' % (i + 1)
        for j, c in enumerate(r):
            xmlrows += '<c r="%s%d" t="s"><v>%d</v></c>' % (chr(65 + j), i + 1, i * len(r) + j)
        xmlrows += "</row>"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/workbook.xml", '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        z.writestr("xl/sharedStrings.xml", '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + "".join("<si><t>" + escape(s) + "</t></si>" for s in shared) + "</sst>")
        z.writestr("xl/worksheets/sheet1.xml", '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + xmlrows + "</sheetData></worksheet>")

make(sys.argv[1], "Trung bình")
make(sys.argv[2], "Sai")
