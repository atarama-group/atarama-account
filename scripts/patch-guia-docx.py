#!/usr/bin/env python3
"""Parche post-generación de la guía docx (compatibilidad WPS/Word):

1. document.xml: elimina <w:pgNumType/> vacíos que docx-js emite en la
   sección de portada y que confunden a WPS.
2. footers: el campo PAGE debe llevar el interruptor de formato explícito.
   El pie del cuerpo lleva el texto distintivo «Atarama Group · Documento
   interno» → \\* arabic; el del índice (romanos) no lleva texto → \\* ROMAN.
Uso: python3 patch-guia-docx.py <fichero.docx>
"""
import re
import shutil
import sys
import tempfile
import zipfile
from pathlib import Path

src = Path(sys.argv[1])
tmp = Path(tempfile.mkdtemp())
with zipfile.ZipFile(src) as z:
    z.extractall(tmp)

# 1. document.xml: quitar pgNumType vacíos
doc_path = tmp / "word" / "document.xml"
xml = doc_path.read_text(encoding="utf-8")
n_empty = len(re.findall(r"<w:pgNumType/>", xml))
xml = xml.replace("<w:pgNumType/>", "")
doc_path.write_text(xml, encoding="utf-8")

# 2. footers: PAGE → PAGE \* ROMAN | \* arabic
patched = []
for f in sorted((tmp / "word").glob("footer*.xml")):
    xml = f.read_text(encoding="utf-8")
    if "PAGE" not in xml:
        continue
    fmt = "arabic" if "Atarama Group" in xml else "ROMAN"
    new = re.sub(
        r"(<w:instrText[^>]*>)\s*PAGE\s*(</w:instrText>)",
        rf"\1 PAGE \\* {fmt} \\* MERGEFORMAT \2",
        xml,
    )
    if new != xml:
        f.write_text(new, encoding="utf-8")
        patched.append(f"{f.name}→{fmt}")

# Reempaquetar conservando el orden original
out = Path(str(src) + ".tmp")
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for item in zipfile.ZipFile(src).infolist():
        z.writestr(item.filename, (tmp / item.filename).read_bytes())
out.replace(src)
shutil.rmtree(tmp)
print(f"OK: {n_empty} pgNumType vacíos eliminados; footers parcheados: {', '.join(patched) or 'ninguno'}")
