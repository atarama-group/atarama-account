#!/usr/bin/env python3
"""Post-proceso WPS del informe: elimina <w:pgNumType/> vacíos y añade el
switch \\* arabic al campo PAGE del pie del cuerpo (compatibilidad WPS)."""
import re
import shutil
import sys
import zipfile

PATH = "/home/z/my-project/download/Atarama-Account-Auditoria-v1.0.0.docx"
TMP = PATH + ".tmp"

with zipfile.ZipFile(PATH, "r") as zin:
    items = zin.infolist()
    data = {i.filename: zin.read(i.filename) for i in items}

# 1. document.xml: sin <w:pgNumType/> vacíos (confunde a WPS)
doc = data["word/document.xml"].decode("utf-8")
doc = doc.replace("<w:pgNumType/>", "")
data["word/document.xml"] = doc.encode("utf-8")

# 2. footers: PAGE → PAGE \* arabic \* MERGEFORMAT (solo el campo PAGE suelto)
patched = 0
for name in list(data):
    if re.match(r"word/footer\d+\.xml$", name):
        xml = data[name].decode("utf-8")
        new = re.sub(
            r"(<w:instrText[^>]*>)\s*PAGE\s*(</w:instrText>)",
            r"\1 PAGE \\* arabic \\* MERGEFORMAT \2",
            xml,
        )
        if new != xml:
            data[name] = new.encode("utf-8")
            patched += 1

with zipfile.ZipFile(TMP, "w", zipfile.ZIP_DEFLATED) as zout:
    for i in items:
        zout.writestr(i, data[i.filename])
shutil.move(TMP, PATH)
print(f"pgNumType limpiados; footers parcheados: {patched}")
