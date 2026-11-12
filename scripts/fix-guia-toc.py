#!/usr/bin/env python3
"""Corrige el TOC de la guía docx tras add_toc_placeholders.py (fix v4).

Estructura real tras el script del skill: un <w:sdt> con el campo TOC
(begin/instr/separate) seguido, dentro del mismo sdtContent, de:
  · 1 párrafo-hyperlink _Toc1 con PAGEREF de resultado VACÍO (se renderiza
    sin número → duplicado visual de la primera entrada), y
  · 28 párrafos planos TOC1/TOC2 con números de página ESTIMADOS.
Todo está dentro del campo: Word regenera el índice al actualizar campos.
Aquí se hace:
  1. borrar el bloque <w:hyperlink w:anchor="_Toc1"> (el duplicado sin nº);
  2. poner en cada entrada plana el número de página REAL, medido del PDF
     renderizado (página de cuerpo = página física − 2: portada + índice).

Uso: python3 fix-guia-toc.py <fichero.docx> <pdf-renderizado>
"""
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

src, pdf = Path(sys.argv[1]), Path(sys.argv[2])

# ── páginas reales medidas del PDF ──────────────────────────────────────────
raw = subprocess.run(["pdftotext", str(pdf), "-"], capture_output=True, text=True).stdout
pages = raw.split("\f")
def real_page_for(text, offset):
    norm = re.sub(r"\s+", " ", text).strip()
    for idx, page in enumerate(pages, start=1):
        if "......" in page:  # página del índice: los títulos también salen ahí
            continue
        if norm in re.sub(r"\s+", " ", page):
            return idx - offset
    return None

tmp = Path(tempfile.mkdtemp())
with zipfile.ZipFile(src) as z:
    z.extractall(tmp)
doc_path = tmp / "word" / "document.xml"
xml = doc_path.read_text(encoding="utf-8")

# ── zona sdtContent del TOC ─────────────────────────────────────────────────
# localizar el sdt que contiene el campo TOC: hacia atrás desde el instr
i_instr = xml.find("TOC \\h")
open_sdt = xml.rfind("<w:sdtContent>", 0, i_instr)
close_sdt = xml.find("</w:sdtContent>", i_instr)
assert open_sdt > 0 and close_sdt > open_sdt, "sdtContent del TOC no encontrado"
region = xml[open_sdt:close_sdt]

# ── 1. eliminar el bloque hyperlink _Toc1 (duplicado sin número) ────────────
dup = re.search(r'<w:hyperlink w:history="1" w:anchor="_Toc1">.*?</w:hyperlink>', region, flags=re.S)
if dup:
    region = region.replace(dup.group(0), "", 1)
    print("bloque hyperlink _Toc1 eliminado (duplicado sin número)")
else:
    print("AVISO: bloque hyperlink _Toc1 no encontrado")

# ── 2. número de página real en cada entrada plana ──────────────────────────
paras = re.findall(r"<w:p\b[^>]*>.*?</w:p>", xml, flags=re.S)
headings = []
for p in paras:
    if re.search(r'<w:pStyle w:val="Heading[12]"/>', p):
        t = "".join(re.findall(r"<w:t[^>]*>([^<]*)</w:t>", p)).strip()
        if t:
            headings.append(t)
print(f"encabezados: {len(headings)}")

# ── 0. compactar las entradas del placeholder para que el índice quepa en
#      UNA página (28 entradas a 120/60 twips lo desbordan a una 2ª página) ──
region, nsp = re.subn(
    r'<w:spacing w:before="120" w:after="60"/>',
    '<w:spacing w:before="40" w:after="20" w:line="240" w:lineRule="auto"/>',
    region,
)
if nsp:
    print(f"entradas compactadas: {nsp}")

# offset dinámico: la 1ª página física que contiene el primer encabezado SIN
# puntos de guía es la página de cuerpo nº 1 → offset = esa física − 1
first = None
for text in headings:
    norm = re.sub(r"\s+", " ", text).strip()
    for idx, page in enumerate(pages, start=1):
        if "......" in page:
            continue
        if norm in re.sub(r"\s+", " ", page):
            first = idx
            break
    if first:
        break
offset = (first - 1) if first else 2
print(f"cuerpo empieza en la página física {first} → offset {offset}")

fixed, missed = 0, []
for text in headings:
    page = real_page_for(text, offset)
    if page is None:
        missed.append(text)
        continue
    esc = re.escape(text)
    pat = re.compile(
        r"(<w:p\b[^>]*>(?:(?!</w:p>).)*?<w:t[^>]*>" + esc +
        r"</w:t>(?:(?!</w:p>).)*?<w:t>)(\d+)(</w:t></w:r></w:p>)",
        flags=re.S,
    )
    new_region, n = pat.subn(lambda m: m.group(1) + str(page) + m.group(3), region, count=1)
    if n:
        region, fixed = new_region, fixed + 1
    else:
        missed.append(text + " (sin coincidencia)")

xml = xml[:open_sdt] + region + xml[close_sdt:]
doc_path.write_text(xml, encoding="utf-8")
out = Path(str(src) + ".tmp")
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for item in zipfile.ZipFile(src).infolist():
        z.writestr(item.filename, (tmp / item.filename).read_bytes())
out.replace(src)
shutil.rmtree(tmp)
print(f"entradas con página real: {fixed}")
print("sin página real:", missed if missed else "ninguna")
