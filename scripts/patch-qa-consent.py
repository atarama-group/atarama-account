# Parche one-shot: añade "acepta_terminos":true a TODOS los cuerpos JSON de
# los qa scripts que aún no lo llevan (registro y login — al login el servidor
# ignora el campo extra, así que es inocuo). Cubre las dos formas del repo:
#   \"password\":\"$VAR\"}   (doble escape dentro de comillas bash)
#   "password":"literal"}    (JSON plano entre comillas simples)
import re
import pathlib

ESCAPED = re.compile(r'(\\"password\\":\\"[^"\\]+\\")\}')  # exige el backslash literal
PLAIN = re.compile(r'((?<!\\)"password":"[^"]+")\}')       # y prohíbe backslash previo

for p in sorted(pathlib.Path(__file__).parent.glob('*.sh')):
    t = original = p.read_text()
    t = ESCAPED.sub(lambda m: m.group(1) + ',\\"acepta_terminos\\":true}', t)
    t = PLAIN.sub(lambda m: m.group(1) + ',"acepta_terminos":true}', t)
    if t != original:
        p.write_text(t)
        print(f'patched {p.name}')
print('done')
