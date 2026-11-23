"""生成预览自测用的 docx / pdf 样例文件（xlsx 由 make-fixtures.mjs 用 SheetJS 生成）"""
import os
import sys
import zipfile

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.environ.get('TEMP', '.'), 'aime-fixtures')
os.makedirs(OUT, exist_ok=True)

CONTENT_TYPES = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>'''

RELS = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>'''

DOC_RELS = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>'''

STYLES = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:spacing w:line="360" w:lineRule="auto"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="Times New Roman" w:eastAsia="仿宋"/><w:sz w:val="32"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:spacing w:before="240" w:after="120"/></w:pPr>
    <w:rPr><w:rFonts w:eastAsia="黑体"/><w:b/><w:sz w:val="36"/></w:rPr>
  </w:style>
</w:styles>'''

DOCUMENT = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>数据安全能力建设汇报</w:t></w:r></w:p>
    <w:p><w:r><w:t>一、总体进展。本季度完成重要敏感数据识别智能体第二轮标注，识别准确率提升至 91.4%。</w:t></w:r></w:p>
    <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>二、关键问题。</w:t></w:r><w:r><w:t>连接器产品与 SAC/TC609 标准的字段对齐尚未闭环。</w:t></w:r></w:p>
    <w:p><w:r><w:t>三、下阶段安排。11 月 18 日启动客户调研，11 月 22 日提交实验室筹建请示。</w:t></w:r></w:p>
    <w:tbl>
      <w:tblPr><w:tblBorders>
        <w:top w:val="single" w:sz="4"/><w:left w:val="single" w:sz="4"/>
        <w:bottom w:val="single" w:sz="4"/><w:right w:val="single" w:sz="4"/>
        <w:insideH w:val="single" w:sz="4"/><w:insideV w:val="single" w:sz="4"/>
      </w:tblBorders></w:tblPr>
      <w:tr><w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>事项</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>责任组</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>时间</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>连接器客户调研</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>产品组</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>11/18</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>实验室筹建请示</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>综合组</w:t></w:r></w:p></w:tc>
            <w:tc><w:p><w:r><w:t>11/22</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:r><w:t>结论：按既定节奏推进，优先保障数据要素流通安全连接器方向。</w:t></w:r></w:p>
    <w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>
  </w:body>
</w:document>'''

docx_path = os.path.join(OUT, '汇报材料.docx')
with zipfile.ZipFile(docx_path, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', CONTENT_TYPES)
    z.writestr('_rels/.rels', RELS)
    z.writestr('word/_rels/document.xml.rels', DOC_RELS)
    z.writestr('word/document.xml', DOCUMENT)
    z.writestr('word/styles.xml', STYLES)

# 最小可用 PDF：一页 A4，含中文用 Helvetica 无法显示，故用英文 + 数字，页面内容仅用于验证阅读器加载
def make_pdf(path):
    objects = []
    objects.append("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    objects.append("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n")
    objects.append(
        "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
    )
    objects.append("4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")
    stream = "BT /F1 20 Tf 72 760 Td (Aime PDF Preview Test) Tj ET\nBT /F1 12 Tf 72 730 Td (Page 1 - rendered by Chromium PDF viewer) Tj ET\n"
    objects.append(f"5 0 obj\n<< /Length {len(stream)} >>\nstream\n{stream}endstream\nendobj\n")

    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj.encode('latin-1'))
    xref_at = len(out)
    out.extend(f"xref\n0 {len(objects) + 1}\n".encode())
    out.extend(b"0000000000 65535 f \n")
    for off in offsets:
        out.extend(f"{off:010d} 00000 n \n".encode())
    out.extend(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref_at}\n%%EOF\n".encode())
    with open(path, 'wb') as f:
        f.write(out)

pdf_path = os.path.join(OUT, '预览测试.pdf')
make_pdf(pdf_path)

print(docx_path)
print(pdf_path)
