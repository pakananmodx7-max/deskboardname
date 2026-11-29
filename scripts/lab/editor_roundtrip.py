#!/usr/bin/env python3
"""
Editor round-trip lab (Phase 4.3 audit) — run by hand, never in CI.

Question it answers: if a Word-like editor opens one of our documents and
saves it again, what survives? In particular the FIELD ANCHORS that tie a
piece of text to a field of the document's data — without them the Smart
Form and the editor cannot stay in sync.

  python3 scripts/lab/editor_roundtrip.py anchor   in.docx out.docx          add both kinds of anchors
  python3 scripts/lab/editor_roundtrip.py report   file.docx [more.docx …]   what is in each file
  python3 scripts/lab/editor_roundtrip.py lo-edit  in.docx out.docx          real edits through LibreOffice (UNO)

`anchor` wraps three texts of the synthetic order in
  • a bookmark            sd_<name>            (what the Phase 3 engine uses)
  • a content control     tag "classn:<path>"  (what Word / ONLYOFFICE show as a field)
The engines under test are driven from outside this script (soffice
--convert-to, Collabora's /cool/convert-to, ONLYOFFICE's ConvertService).

Synthetic documents only. Nothing here reads or prints document text of a
real file: `report` prints counts and anchor names.
"""
import hashlib
import re
import sys
import zipfile

W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'

# (name, field path, text as it appears in the synthetic order)
TARGETS = [
    ('subject', 'subject', 'แต่งตั้งคณะกรรมการดำเนินงานกิจกรรมสัปดาห์วิทยาศาสตร์แห่งชาติ ประจำปีการศึกษา 2569'),
    ('group1', 'groups.0.name', 'คณะกรรมการอำนวยการ'),
    ('signer', 'signer.position', 'ผู้อำนวยการโรงเรียนตัวอย่างวิทยา'),
]


def rewrite(src, dst, change):
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == 'word/document.xml':
                data = change(data.decode('utf-8')).encode('utf-8')
            zout.writestr(item, data)


def anchor(src, dst):
    """Bookmark + content control around each target (the run is split so only the value is inside)."""
    counter = [100]

    def change(xml):
        for name, path, text in TARGETS:
            run = re.search(r'<w:r>(<w:rPr>(?:(?!</w:rPr>).)*</w:rPr>)<w:t[^>]*>([^<]*' + re.escape(text) + r'[^<]*)</w:t></w:r>', xml)
            if not run:
                print(f'  ! target not found: {name}')
                continue
            rpr, whole = run.group(1), run.group(2)
            before, after = whole.split(text, 1)
            piece = lambda t: f'<w:r>{rpr}<w:t xml:space="preserve">{t}</w:t></w:r>' if t else ''
            counter[0] += 1
            n = counter[0]
            wrapped = (
                piece(before)
                + f'<w:bookmarkStart w:id="{n}" w:name="sd_{name}"/>'
                + f'<w:sdt><w:sdtPr><w:alias w:val="{name}"/><w:tag w:val="classn:{path}"/><w:id w:val="{n}"/><w:text/></w:sdtPr><w:sdtContent>{piece(text)}</w:sdtContent></w:sdt>'
                + f'<w:bookmarkEnd w:id="{n}"/>'
                + piece(after)
            )
            xml = xml[:run.start()] + wrapped + xml[run.end():]
        return xml

    rewrite(src, dst, change)


def text_of(fragment):
    return ''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', fragment))


def report(path):
    with zipfile.ZipFile(path) as z:
        names = z.namelist()
        xml = z.read('word/document.xml').decode('utf-8')
        styles = z.read('word/styles.xml').decode('utf-8') if 'word/styles.xml' in names else ''
        media = sorted(n for n in names if n.startswith('word/media/'))
        hashes = [hashlib.sha256(z.read(n)).hexdigest()[:10] for n in media]
        headers = [n for n in names if re.match(r'word/(header|footer)\d*\.xml', n)]
    bookmarks = {}
    for m in re.finditer(r'<w:bookmarkStart\b[^>]*w:id="(\d+)"[^>]*w:name="(sd_\w+)"[^>]*/>', xml):
        end = re.search(r'<w:bookmarkEnd\b[^>]*w:id="' + m.group(1) + r'"[^>]*/>', xml[m.end():])
        bookmarks[m.group(2)] = text_of(xml[m.end():m.end() + end.start()]) if end else None
    controls = {}
    for m in re.finditer(r'<w:sdt>(.*?)</w:sdt>', xml, re.S):
        tag = re.search(r'<w:tag w:val="(classn:[^"]+)"', m.group(1))
        if tag:
            controls[tag.group(1)] = text_of(m.group(1))
    page = re.search(r'<w:pgSz[^>]*w:w="(\d+)"[^>]*w:h="(\d+)"', xml)
    mar = re.search(r'<w:pgMar\b[^>]*/>', xml)
    margins = tuple((re.search(r'w:%s="(\d+)"' % side, mar.group(0)) or [None, None])[1] for side in ('top', 'right', 'bottom', 'left')) if mar else None
    fonts = sorted(set(re.findall(r'w:(?:ascii|cs)="([^"]+)"', xml + styles)))
    out = {
        'paragraphs': len(re.findall(r'<w:p[ >]', xml)),
        'tables': len(re.findall(r'<w:tbl>', xml)),
        'images': f'{len(media)} {hashes}',
        'drawings in body': len(re.findall(r'<w:drawing>|<w:pict>', xml)),
        'headers/footers': len(headers),
        'page (twips)': page.groups() if page else None,
        'margins t/r/b/l': margins,
        'fonts named': fonts[:6],
        'paragraph style ids used': sorted(set(re.findall(r'<w:pStyle w:val="([^"]+)"', xml)))[:8],
        'style names (styles.xml)': sorted(set(n for n in re.findall(r'<w:name w:val="([^"]+)"', styles) if 'Class N' in n)),
        'body first-line indent / line': (re.findall(r'w:firstLine="(\d+)"', styles + xml)[:1], sorted(set(re.findall(r'w:line="(\d+)"', styles + xml)))[:3]),
        'jc values': sorted(set(re.findall(r'<w:jc w:val="(\w+)"', xml + styles))),
        'bookmarks sd_*': bookmarks,
        'content controls classn:*': controls,
    }
    print(f'── {path}')
    for key, value in out.items():
        print(f'   {key}: {value}')


def lo_edit(src, dst):
    """Edits made by LibreOffice itself (the engine of Collabora Online), like a person typing in the editor."""
    import subprocess
    import time
    import uno
    from com.sun.star.beans import PropertyValue

    def prop(name, value):
        p = PropertyValue()
        p.Name, p.Value = name, value
        return p

    port = 2002
    office = subprocess.Popen(['soffice', '--headless', '--norestore', f'--accept=socket,host=127.0.0.1,port={port};urp;', '-env:UserInstallation=file:///tmp/lo-roundtrip-profile'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        resolver = uno.getComponentContext().ServiceManager.createInstanceWithContext('com.sun.star.bridge.UnoUrlResolver', uno.getComponentContext())
        for _ in range(60):
            try:
                ctx = resolver.resolve(f'uno:socket,host=127.0.0.1,port={port};urp;StarOffice.ComponentContext')
                break
            except Exception:
                time.sleep(0.5)
        desktop = ctx.ServiceManager.createInstanceWithContext('com.sun.star.frame.Desktop', ctx)
        doc = desktop.loadComponentFromURL(uno.systemPathToFileUrl(src), '_blank', 0, (prop('Hidden', True),))

        def replace(find, new):
            d = doc.createReplaceDescriptor()
            d.SearchString, d.ReplaceString = find, new
            return doc.replaceAll(d)

        # 1. a person retypes part of a bound text (the subject)
        print('  edit 1 — retype inside a field:', replace('สัปดาห์วิทยาศาสตร์แห่งชาติ ประจำปีการศึกษา 2569', 'วันวิทยาศาสตร์ ประจำปีการศึกษา 2570'), 'replacement(s)')
        # 2. … and edits text that is NOT bound to any field
        print('  edit 2 — free text outside any field:', replace('เพื่อให้เกิดผลดีแก่ทางราชการสืบไป', 'เพื่อให้เกิดผลดีแก่ทางราชการและนักเรียนสืบไป'), 'replacement(s)')
        # 3. formatting: the whole document one size larger line spacing, a paragraph made bold
        text = doc.Text
        cursor = text.createTextCursor()
        cursor.gotoStart(False)
        cursor.gotoEndOfParagraph(True)
        cursor.gotoNextParagraph(True)
        cursor.CharWeight = 150.0
        # 4. structure: a new paragraph typed at the end
        text.insertString(text.getEnd(), '\rหมายเหตุ: ย่อหน้านี้พิมพ์เพิ่มในตัวแก้ไข', False)
        doc.storeToURL(uno.systemPathToFileUrl(dst), (prop('FilterName', 'MS Word 2007 XML'),))
        doc.close(True)
    finally:
        office.terminate()


if __name__ == '__main__':
    command = sys.argv[1] if len(sys.argv) > 1 else ''
    if command == 'anchor':
        anchor(sys.argv[2], sys.argv[3])
    elif command == 'report':
        for path in sys.argv[2:]:
            report(path)
    elif command == 'lo-edit':
        lo_edit(sys.argv[2], sys.argv[3])
    else:
        print(__doc__)
