#!/usr/bin/env python3
"""Quita la primera entrada de TOC que el placeholder script deja dentro del
párrafo que abre el campo (begin+instrText+separate+hyperlink): ese párrafo
queda vacío visualmente y las 19 entradas inyectadas siguen al completo.
Uso: python3 fix-toc-duplicado.py <docx>
"""
import sys, re, zipfile, shutil, tempfile
from pathlib import Path

path = Path(sys.argv[1])
with zipfile.ZipFile(path) as z:
    names = z.namelist()
    data = {n: z.read(n) for n in names}

xml = data['word/document.xml'].decode('utf-8')

# Párrafo que abre el campo TOC y contiene una entrada de texto tras el separate.
pat = re.compile(
    r'(<w:r>\s*<w:fldChar w:fldCharType="separate"/>\s*</w:r>)'   # separate
    r'(\s*<w:hyperlink[^>]*>.*?</w:hyperlink>)',                   # primera entrada dentro del campo
    re.S,
)
m = pat.search(xml)
if not m:
    print('sin duplicado: nada que hacer')
    sys.exit(0)

xml = xml[:m.start(2)] + xml[m.end(2):]
data['word/document.xml'] = xml.encode('utf-8')

tmp = tempfile.NamedTemporaryFile(delete=False, suffix='.docx')
tmp.close()
with zipfile.ZipFile(tmp.name, 'w', zipfile.ZIP_DEFLATED) as z:
    for n in names:
        z.writestr(n, data[n])
shutil.move(tmp.name, path)
print('entrada duplicada del TOC eliminada')
