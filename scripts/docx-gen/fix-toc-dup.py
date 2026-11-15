# Elimina la entrada de muestra que docx-js deja DENTRO del resultado del
# campo TOC (párrafo TOC1 sin número de página al final): al renderizar se ve
# como la sección 1 duplicada. Solo toca TOC1 cuyo texto NO termina en dígito
# (las entradas reales llevan PAGEREF y terminan en número).
import re
import shutil
import sys
import zipfile

path = sys.argv[1]
tmp = path + '.tmp'

with zipfile.ZipFile(path) as z:
    names = z.namelist()
    data = {n: z.read(n) for n in names}

xml = data['word/document.xml'].decode('utf-8')
paras = re.findall(r'<w:p\b(?:(?!</w:p>).)*?</w:p>', xml, re.S)
removed = 0
for p in paras:
    if 'w:val="TOC1"' not in p:
        continue
    texts = ''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', p))
    # Las entradas reales (placeholders) terminan con su número de página;
    # la muestra de docx-js queda sin número (su PAGEREF no resolvió).
    if texts and not re.search(r'\d\s*$', texts):
        xml = xml.replace(p, '', 1)
        removed += 1

data['word/document.xml'] = xml.encode('utf-8')
with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_DEFLATED) as z:
    for n in names:
        z.writestr(n, data[n])
shutil.move(tmp, path)
print(f'eliminadas {removed} entradas de muestra del TOC')
