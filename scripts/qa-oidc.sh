#!/usr/bin/env bash
# QA E2E — Inicio de sesión federado OIDC: las apps del grupo autentican a sus
# usuarios con Atarama Account. Flujo completo (discovery → authorize →
# consentimiento → código → token → id_token RS256 verificado contra el JWKS
# → userinfo → picture firmada), más PKCE S256, un solo uso del código,
# expiración, cuenta suspendida, app revocada, permisos owner-only y el flujo
# COMPLETO en el navegador. TODO en UNA llamada (el sandbox mata procesos).
set -u
cd /home/z/my-project

BASE=http://localhost:3000
ISS=$BASE
CALLBACK=http://localhost:9099/cb
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0
mkdir -p qa-shots

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
OWNER="qaown$STAMP"
USER1="qausr$STAMP"
ADMIN1="qaadm$STAMP"

echo "== 0. Postgres + servidor standalone (build reciente) =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -20 server.log; exit 1; }

# Limpieza idempotente: si una tabla aún no existe (BD nueva), nada que borrar.
CLEAN=$(node -e '
const{PrismaClient}=require("@prisma/client");
const p=new PrismaClient();
(async()=>{
  for (const t of ["oidcClient","oidcCode","oidcToken","oidcSigningKey","emailAppKey","oidcAuthorization","paymentAppKey","mercadoPagoConfig"]) {
    try { await p[t].deleteMany({}); } catch { /* tabla nueva: se creará */ }
  }
  try { await p.activityLog.deleteMany({type:{in:["oidc_login","oidc_app"]}}); } catch {}
  console.log("ok");
})().finally(()=>p.$disconnect())')
[ "$CLEAN" = "ok" ] && ok "tablas OIDC limpias" || bad "no se pudo limpiar"

# cookie(username): registra y entra; devuelve la cookie de sesión.
REG() {
  local XFF="10.8.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())'; }
# HTTP: guarda el cuerpo en /tmp/qa-oidc.json y deja R_CODE (http) y R_LOC
# (Location del 302, si lo hubo) como variables globales. SIN eval: las
# Location traen & crudos y el eval los parsearía como "background".
R_CODE=0; R_LOC=""
HTTP() {
  local XFF="10.8.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  local OUT
  OUT=$(curl -sS -o /tmp/qa-oidc.json -w '%{http_code}|%{redirect_url}' \
    -H "X-Forwarded-For: $XFF" "${@:2}" "$1" 2>&1) || { echo "curl-fail: $OUT" >&2; R_CODE=999; R_LOC=""; return 0; }
  R_CODE=${OUT%%|*}
  R_LOC=${OUT#*|}
}
BODY() { node -e 'console.log(require("fs").readFileSync("/tmp/qa-oidc.json","utf8"))'; }
JGET() { node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-oidc.json","utf8"));console.log(String(j?.'"$1"' ?? ""))'; }
# TOKEN: canjea un código (form-urlencoded, la spec). $1=client_id $2=secret $3=code $4=redirect_uri $5=verifier-opcional
TOKEN() {
  local XFF="10.8.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  local D="grant_type=authorization_code&code=$3&redirect_uri=$4&client_id=$1&client_secret=$2"
  [ -n "${5:-}" ] && D="$D&code_verifier=$5"
  curl -s -o /tmp/qa-oidc.json -w '%{http_code}' -H "X-Forwarded-For: $XFF" \
    -H 'Content-Type: application/x-www-form-urlencoded' -X POST -d "$D" "$BASE/api/oidc/token"
}

echo "== 1. Cuentas, registro de app, discovery y JWKS =="
CK_O=$(REG "$OWNER") && [ -n "$CK_O" ] && ok "owner registrado y con sesión" || { bad "sin cookie owner"; exit 1; }
ROLE "$OWNER" owner >/dev/null && ok "promovido a owner" || bad "promoción owner"
CK_U=$(REG "$USER1") && [ -n "$CK_U" ] && ok "usuario normal registrado" || bad "sin cookie usuario"
CK_A=$(REG "$ADMIN1") && [ -n "$CK_A" ] && ok "admin registrado" || bad "sin cookie admin"
ROLE "$ADMIN1" admin >/dev/null && ok "promovido a admin" || bad "promoción admin"

HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' \
  -d '{"name":"App Login QA","redirectUris":["'"$CALLBACK"'"]}'
CID=$(JGET app.clientId); CSEC=$(JGET clientSecret); EKEY=$(JGET emailKey); AID=$(JGET app.id)
if [ "$R_CODE" = 200 ] && echo "$CID" | grep -qE '^app_' && echo "$CSEC" | grep -qE '^acs_' && echo "$EKEY" | grep -qE '^atma_'; then
  ok "app registrada: client_id + client_secret + emailKey, UNA vez"
else
  bad "registro de app: $R_CODE ($CID/$CSEC/$EKEY)"; exit 1
fi
HTTP "$BASE/api/admin/aplicaciones" -H "Cookie: $CK_A"
[ "$R_CODE" = 403 ] && ok "admin NO ve Aplicaciones: 403 (owner-only)" || bad "GET apps admin: $R_CODE"
HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"name":"Colada","redirectUris":["'"$CALLBACK"'"]}'
[ "$R_CODE" = 403 ] && ok "admin NO registra apps: 403" || bad "POST apps admin: $R_CODE"

HTTP "$BASE/.well-known/openid-configuration"
OUT=$(node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-oidc.json","utf8"));console.log([j.issuer==="'"$ISS"'",!!j.authorization_endpoint,!!j.token_endpoint,!!j.userinfo_endpoint,!!j.jwks_uri,j.id_token_signing_alg_values_supported[0]==="RS256"].join("|"))')
[ "$R_CODE" = 200 ] && [ "$OUT" = "true|true|true|true|true|true" ] && ok "discovery OIDC completo (issuer, endpoints, RS256)" || bad "discovery: $R_CODE / $OUT"
HTTP "$BASE/api/oidc/jwks"
OUT=$(node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-oidc.json","utf8"));const k=j.keys[0];console.log([k.kty==="RSA",k.alg==="RS256",k.use==="sig",!!k.n,!!k.e].join("|"))')
[ "$R_CODE" = 200 ] && [ "$OUT" = "true|true|true|true|true" ] && ok "JWKS público con kid/RS256 (firma verificable sin secretos)" || bad "jwks: $R_CODE / $OUT"

echo "== 2. authorize: validaciones de la petición =="
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=$CID&redirect_uri=$CALLBACK&state=st1"
if [ "$R_CODE" = 302 ] && echo "$R_LOC" | grep -q '^'"$BASE"'/[?]next=%2Fapi%2Foidc%2Fauthorize'; then
  ok "sin sesión: redirige a /?next= (SSO tras el login)"
else
  bad "authorize sin sesión: $R_CODE → $R_LOC"
fi
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=$CID&redirect_uri=$CALLBACK&state=st2" -H "Cookie: $CK_O"
if [ "$R_CODE" = 302 ] && echo "$R_LOC" | grep -q '^'"$BASE"'/autorizar'; then
  ok "con sesión: redirige al consentimiento /autorizar"
else
  bad "authorize con sesión: $R_CODE → $R_LOC"
fi
HTTP "$BASE/autorizar?response_type=code&client_id=$CID&redirect_uri=$CALLBACK&state=st2" -H "Cookie: $CK_O"
OUT=$(BODY | grep -c "Entrar en" || true)
[ "$R_CODE" = 200 ] && [ "$OUT" -ge 1 ] && ok "consentimiento renderiza app y usuario" || bad "/autorizar: $R_CODE / $OUT"
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=app_inventado123&redirect_uri=$CALLBACK"
[ "$R_CODE" = 400 ] && [ -z "$R_LOC" ] && ok "client_id desconocido: 400 SIN redirect" || bad "cliente inventado: $R_CODE → $R_LOC"
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=$CID&redirect_uri=http://evil.example.com/cb"
[ "$R_CODE" = 400 ] && [ -z "$R_LOC" ] && ok "redirect_uri no registrado: 400 SIN redirect" || bad "redirect no registrado: $R_CODE → $R_LOC"
HTTP "$BASE/api/oidc/authorize?response_type=token&client_id=$CID&redirect_uri=$CALLBACK&state=st3"
if [ "$R_CODE" = 302 ] && echo "$R_LOC" | grep -q '^'"$CALLBACK" && echo "$R_LOC" | grep -q 'error=unsupported_response_type'; then
  ok "response_type malo: error OIDC EN EL redirect_uri"
else
  bad "response_type: $R_CODE → $R_LOC"
fi
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=$CID&redirect_uri=$CALLBACK&scope=openid+admin&state=st4"
echo "$R_LOC" | grep -q 'error=invalid_scope' && ok "scope desconocido: error=invalid_scope" || bad "scope: $R_LOC"
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=$CID&redirect_uri=$CALLBACK&code_challenge=E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM&code_challenge_method=plain"
echo "$R_LOC" | grep -q 'error=invalid_request' && ok "PKCE plain rechazado (solo S256)" || bad "pkce plain: $R_LOC"

echo "== 3. Consentimiento: POST authorize =="
HTTP "$BASE/api/oidc/authorize" -X POST -H 'Content-Type: application/json' \
  -d '{"clientId":"'"$CID"'","redirectUri":"'"$CALLBACK"'","scope":"openid profile","state":"st2"}'
[ "$R_CODE" = 401 ] && ok "consent sin sesión: 401" || bad "POST sin sesión: $R_CODE"
HTTP "$BASE/api/oidc/authorize" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' \
  -d '{"clientId":"'"$CID"'","redirectUri":"'"$CALLBACK"'","scope":"openid profile","state":"st2"}'
REDIR=$(JGET redirect)
if [ "$R_CODE" = 200 ] && echo "$REDIR" | grep -q "$CALLBACK?code=" && echo "$REDIR" | grep -q 'state=st2'; then
  ok "código emitido y de vuelta a la app con state intacto"
else
  bad "consent: $R_CODE / $REDIR"
fi
CODE_TOKEN=$(echo "$REDIR" | grep -oE 'code=[A-Za-z0-9_-]+' | cut -d= -f2)
[ ${#CODE_TOKEN} -ge 20 ] && ok "código de 32 bytes (base64url)" || bad "código vacío"

echo "== 4. token: canje del código por tokens =="
CODE=$(TOKEN "$CID" "" "$CODE_TOKEN" "$CALLBACK")
[ "$CODE" = 401 ] && ok "sin client_secret: 401 invalid_client" || bad "token sin secreto: $CODE"
CODE=$(TOKEN "$CID" "acs_inventado$STAMP" "$CODE_TOKEN" "$CALLBACK")
[ "$CODE" = 401 ] && ok "client_secret erróneo: 401" || bad "token secreto malo: $CODE"
CODE=$(TOKEN "$CID" "$CSEC" "$CODE_TOKEN" "http://localhost:9099/otra")
[ "$CODE" = 400 ] && ok "redirect_uri distinto al del código: 400 invalid_grant" || bad "redirect distinto: $CODE"
CODE=$(TOKEN "$CID" "$CSEC" "$CODE_TOKEN" "$CALLBACK")
[ "$CODE" = 200 ] && ok "token emitido" || { bad "token correcto: $CODE"; BODY; }
AT=$(JGET access_token); IT=$(JGET id_token); EXPIRES=$(JGET expires_in); SCOPE=$(JGET scope)
[ ${#AT} -ge 40 ] && [ ${#IT} -ge 100 ] && [ "$EXPIRES" = 3600 ] && [ "$SCOPE" = "openid profile" ] && ok "access_token + id_token + expires_in=3600 + scope" || bad "forma del token: $AT/$EXPIRES/$SCOPE"
OUT=$(T="$IT" ISS="$ISS" CID="$CID" BASE="$BASE" node --input-type=module -e '
const {createRemoteJWKSet, jwtVerify} = await import("jose");
const JWKS = createRemoteJWKSet(new URL(process.env.BASE + "/api/oidc/jwks"));
try {
  const {payload, protectedHeader} = await jwtVerify(process.env.T, JWKS, {issuer: process.env.ISS, audience: process.env.CID});
  console.log([protectedHeader.alg==="RS256", !!protectedHeader.kid,
    typeof payload.sub==="string", payload.name.startsWith("qaown"), payload.role==="owner",
    typeof payload.exp==="number", typeof payload.updated_at==="number"].join("|"));
} catch (e) { console.log("verify-fail: " + e.message); }')
[ "$OUT" = "true|true|true|true|true|true|true" ] && ok "id_token RS256 firmado y VERIFICADO contra el JWKS (iss/aud/sub/name/role)" || bad "verify id_token: $OUT"
CODE=$(TOKEN "$CID" "$CSEC" "$CODE_TOKEN" "$CALLBACK")
[ "$CODE" = 400 ] && ok "código REUTILIZADO: 400 (un solo uso, atómico)" || bad "reuso: $CODE"

echo "== 5. userinfo y picture firmada =="
HTTP "$BASE/api/oidc/userinfo"
[ "$R_CODE" = 401 ] && ok "userinfo sin token: 401" || bad "userinfo sin token: $R_CODE"
HTTP "$BASE/api/oidc/userinfo" -H "Authorization: Bearer basura$STAMP"
[ "$R_CODE" = 401 ] && ok "userinfo con token inventado: 401" || bad "userinfo basura: $R_CODE"
HTTP "$BASE/api/oidc/userinfo" -H "Authorization: Bearer $AT"
OUT=$(node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-oidc.json","utf8"));console.log([typeof j.sub==="string",j.name.startsWith("qaown"),j.role==="owner","picture" in j,"role" in j,"email" in j===false].join("|"))')
[ "$R_CODE" = 200 ] && [ "$OUT" = "true|true|true|true|true|true" ] && ok "userinfo: id, nombre, imagen y rol — nada más (sin email: la cuenta NO tiene correo verificado)" || bad "userinfo: $R_CODE / $OUT"
CODE=$(curl -s -o /tmp/qa-oidc.json -w '%{http_code}' "$BASE/api/oidc/photo/qa-falso?exp=$(( $(date +%s) + 600 ))&sig=forjada")
[ "$CODE" = 404 ] && ok "picture con firma forjada: 404" || bad "firma forjada: $CODE"

echo "== 6. PKCE S256 completo (con usuario que TIENE foto) =="
PNG='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
echo "$PNG" | base64 -d > /tmp/qa-photo.png
CODE=$(curl -s -o /tmp/qa-oidc.json -w '%{http_code}' -X POST "$BASE/api/profile/photo" -H "Cookie: $CK_U" -F 'photo=@/tmp/qa-photo.png')
[ "$CODE" = 200 ] && ok "el usuario sube su foto (para el claim picture)" || bad "foto: $CODE"
# v6.5 — email en los claims: le damos al usuario un correo VERIFICADO directo
# en la BD (el flujo de verificación lo cubre qa-profile/qa-recuperación; aquí
# solo importa cómo llega a las apps hermanas).
# Email ESTAMPADO: User.email es @unique y un correo fijo chocaría con el
# usuario de una corrida anterior que no se borra (hallazgo de auditoría v6.5:
# el P2002 silencioso dejaba la suite sin email y las aserciones en rojo).
node --env-file=.env -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.argv[1]},data:{email:"qaemail."+process.argv[2]+"@atarama.test",emailVerifiedAt:new Date()}}).then(()=>p.$disconnect()).catch(e=>{console.error("seed email:",e.message);process.exit(1)})' "$USER1" "$STAMP" >/dev/null
ok "usuario con correo VERIFICADO (para los claims email/email_verified)"
PKCE=$(node -e 'const{randomBytes,createHash}=require("crypto");const v=randomBytes(48).toString("base64url");const c=createHash("sha256").update(v).digest("base64url");console.log(v+"|"+c)')
VER=${PKCE%%|*}; CHAL=${PKCE##*|}
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=$CID&redirect_uri=$CALLBACK&state=st6&nonce=n-abc123&code_challenge=$CHAL&code_challenge_method=S256" -H "Cookie: $CK_U"
if [ "$R_CODE" = 302 ] && echo "$R_LOC" | grep -q '^'"$BASE"'/autorizar'; then
  ok "authorize con PKCE S256 aceptado"
else
  bad "authorize pkce: $R_CODE → $R_LOC"
fi
HTTP "$BASE/api/oidc/authorize" -X POST -H "Cookie: $CK_U" -H 'Content-Type: application/json' \
  -d '{"clientId":"'"$CID"'","redirectUri":"'"$CALLBACK"'","scope":"openid profile","state":"st6","nonce":"n-abc123","codeChallenge":"'"$CHAL"'"}'
REDIR6=$(JGET redirect)
CODE6=$(echo "$REDIR6" | grep -oE 'code=[A-Za-z0-9_-]+' | cut -d= -f2)
[ "$R_CODE" = 200 ] && [ ${#CODE6} -ge 20 ] && ok "consent del usuario con challenge guardado" || bad "consent pkce: $R_CODE / $REDIR6"
CODE=$(TOKEN "$CID" "$CSEC" "$CODE6" "$CALLBACK")
[ "$CODE" = 400 ] && ok "token SIN code_verifier cuando hubo challenge: 400" || bad "pkce sin verifier: $CODE"
CODE=$(TOKEN "$CID" "$CSEC" "$CODE6" "$CALLBACK" "verifier-truncado")
[ "$CODE" = 400 ] && ok "code_verifier incorrecto: 400" || bad "pkce verifier malo: $CODE"
CODE=$(TOKEN "$CID" "$CSEC" "$CODE6" "$CALLBACK" "$VER")
[ "$CODE" = 200 ] && ok "code_verifier correcto: token emitido" || { bad "pkce verifier bueno: $CODE"; BODY; }
IT6=$(JGET id_token); AT6=$(JGET access_token)
OUT=$(T="$IT6" ISS="$ISS" CID="$CID" BASE="$BASE" EMAIL="qaemail.$STAMP@atarama.test" node --input-type=module -e '
const {createRemoteJWKSet, jwtVerify} = await import("jose");
const JWKS = createRemoteJWKSet(new URL(process.env.BASE + "/api/oidc/jwks"));
const {payload} = await jwtVerify(process.env.T, JWKS, {issuer: process.env.ISS, audience: process.env.CID});
console.log([payload.nonce==="n-abc123", payload.role==="user", (payload.picture||"").includes("/api/oidc/photo/"), (payload.picture||"").includes("sig="),
  payload.email===process.env.EMAIL, payload.email_verified===true].join("|"));')
[ "$OUT" = "true|true|true|true|true|true" ] && ok "id_token con nonce, rol, picture firmada y EMAIL VERIFICADO (email + email_verified)" || bad "claims pkce: $OUT"
PURL=$(T="$AT6" BASE="$BASE" node --input-type=module -e '
const res = await fetch(process.env.BASE + "/api/oidc/userinfo", {headers:{Authorization:"Bearer " + process.env.T}});
const j = await res.json(); console.log([j.picture || "", j.email || "", String(j.email_verified ?? "")].join("|"));')
UEMAIL=$(echo "$PURL" | cut -d'|' -f2); UVER=$(echo "$PURL" | cut -d'|' -f3); PURL=$(echo "$PURL" | cut -d'|' -f1)
[ "$UEMAIL" = "qaemail.$STAMP@atarama.test" ] && [ "$UVER" = "true" ] && ok "userinfo con email + email_verified (mismos claims que el id_token)" || bad "userinfo email: $UEMAIL/$UVER"
CODE=$(curl -s -o /tmp/qa-oidc-photo.bin -w '%{http_code}' "$PURL")
MIME=$(file -b --mime-type /tmp/qa-oidc-photo.bin 2>/dev/null || echo '?')
[ "$CODE" = 200 ] && [ "$MIME" = "image/png" ] && ok "picture firmada sirve la foto (image/png)" || bad "picture fetch: $CODE / $MIME"

echo "== 7. Código expirado (5 min) =="
HTTP "$BASE/api/oidc/authorize" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' \
  -d '{"clientId":"'"$CID"'","redirectUri":"'"$CALLBACK"'","scope":"openid profile","state":"st7"}'
REDIR7=$(JGET redirect)
CODE7=$(echo "$REDIR7" | grep -oE 'code=[A-Za-z0-9_-]+' | cut -d= -f2)
node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.oidcCode.update({where:{codeHash:require("crypto").createHash("sha256").update(process.argv[1]).digest("hex")},data:{expiresAt:new Date(Date.now()-1000)}}).then(()=>p.$disconnect())' "$CODE7" >/dev/null
CODE=$(TOKEN "$CID" "$CSEC" "$CODE7" "$CALLBACK")
[ "$CODE" = 400 ] && ok "código caducado: 400 invalid_grant" || bad "expirado: $CODE"

echo "== 8. Cuenta suspendida no autoriza =="
node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.argv[1]},data:{suspendedAt:new Date()}}).then(()=>p.$disconnect())' "$USER1" >/dev/null
HTTP "$BASE/api/oidc/authorize" -X POST -H "Cookie: $CK_U" -H 'Content-Type: application/json' \
  -d '{"clientId":"'"$CID"'","redirectUri":"'"$CALLBACK"'","scope":"openid profile","state":"st8"}'
[ "$R_CODE" = 401 ] && ok "cuenta suspendida: consent 401" || bad "suspendida: $R_CODE"
node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.argv[1]},data:{suspendedAt:null}}).then(()=>p.$disconnect())' "$USER1" >/dev/null
CODE=$(curl -s -o /tmp/qa-oidc.json -w '%{http_code}' "$BASE/api/oidc/userinfo" -H "Authorization: Bearer $AT6")
[ "$CODE" = 200 ] && ok "reactivada: su access_token sigue vivo (1 h)" || bad "reactivada userinfo: $CODE"

echo "== 9. App revocada: cliente + clave + tokens mueren =="
HTTP "$BASE/api/admin/aplicaciones" -X DELETE -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d "{\"id\":\"$AID\"}"
[ "$R_CODE" = 200 ] && ok "owner revoca la app" || bad "revoke app: $R_CODE"
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=$CID&redirect_uri=$CALLBACK&state=st9" -H "Cookie: $CK_O"
[ "$R_CODE" = 400 ] && ok "authorize con cliente revocado: 400" || bad "authorize revocada: $R_CODE"
CODE=$(curl -s -o /tmp/qa-oidc.json -w '%{http_code}' "$BASE/api/oidc/userinfo" -H "Authorization: Bearer $AT6")
[ "$CODE" = 401 ] && ok "los access tokens vivos de la app quedan revocados: 401" || bad "tokens revocados: $CODE"
CODE=$(curl -s -o /tmp/qa-oidc.json -w '%{http_code}' -H "X-Forwarded-For: 10.8.55.5" -H "Authorization: Bearer $EKEY" \
  -X POST -H 'Content-Type: application/json' -d '{"to":"a@b.co","subject":"x","text":"x"}' "$BASE/api/email/send")
[ "$CODE" = 401 ] && ok "la clave email de la app revocada: 401" || bad "email key revocada: $CODE"

echo "== 10. Auditoría del login federado =="
AUD=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();Promise.all([p.activityLog.count({where:{type:"oidc_login"}}),p.activityLog.count({where:{type:"oidc_app"}})]).then(([a,b])=>console.log([a>0,b>0].join("|"))).finally(()=>p.$disconnect())')
[ "$AUD" = "true|true" ] && ok "oidc_login (consentimientos) y oidc_app (gestión) en el historial" || bad "auditoría oidc: $AUD"
HTTP "$BASE/api/auth/activity?page=1" -H "Cookie: $CK_U"
OUT=$(BODY | grep -c "Autorizaste «App Login QA»" || true)
[ "$R_CODE" = 200 ] && [ "$OUT" -ge 1 ] && ok "el usuario ve en SU historial: «Autorizaste «App Login QA»»" || bad "historial usuario: $R_CODE / $OUT"

echo "== 11. Navegador: flujo completo de inicio federado =="
# La app "App Login QA" fue revocada en la sección 9: registrar una nueva.
HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"name":"App Navegador","redirectUris":["'"$CALLBACK"'"]}'
CID2=$(JGET app.clientId)
AUTH_URL="$BASE/api/oidc/authorize?response_type=code&client_id=$CID2&redirect_uri=$CALLBACK&state=st11&nonce=n-11"
# Pre-calienta el login por API antes del navegador (lección de qa-2fa): con el
# standalone recién arrancado, la PRIMERA compilación del POST /api/auth/login
# podía superar la espera del navegador y cascaba el SSO completo.
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 10.9.61.1' -d '{"username":"warmup-no-existe","password":"Warmup1a!","acepta_terminos":true}' || true
sleep 1
agent-browser cookies clear >/dev/null 2>&1
agent-browser open "$AUTH_URL" >/dev/null 2>&1
# Sin sesión el /authorize manda a la portada (?next=...). La portada tarda en
# hidratarse: un ÚNICO clic en «Entrar» antes de la hidratación no navega
# (hallazgo v5.4) — se espera la portada, se clica, pausa, y se vuelve a clicar.
agent-browser wait --text "Ya tengo cuenta" --timeout 30000 >/dev/null 2>&1
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
sleep 1.5
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
agent-browser wait --text "Username" --timeout 30000 >/dev/null 2>&1
agent-browser find label "Username" fill "$USER1" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$QA_PWD" >/dev/null 2>&1
# Deja ganar a la hidratación y vuelve a llenar: el texto del form aparece con
# el SSR pero el control React nace al hidratarse (hallazgo v5.4, igual que
# qa-email-send) — llenar antes deja el form vacío y el Enter no entra.
sleep 2
agent-browser find label "Username" fill "$USER1" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$QA_PWD" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
agent-browser wait --text "Entrar en «App Navegador»" --timeout 30000 >/dev/null 2>&1 && ok "tras el login: consentimiento de la app (SSO real)" || bad "sin consentimiento: $(agent-browser get url)"
agent-browser screenshot qa-shots/oidc-01-consentimiento.png >/dev/null 2>&1
# El callback de la "app" (localhost:9099): un mini-servidor captura la URL
# de retorno EXACTA que el navegador recibe — como haría la app real.
rm -f /tmp/qa-callback.txt
node -e 'require("http").createServer((req,res)=>{require("fs").appendFileSync("/tmp/qa-callback.txt",req.url+"\n");res.end("ok")}).listen(9099)' >/dev/null 2>&1 &
CBPID=$!
sleep 1
agent-browser find role button click --name "Autorizar" >/dev/null 2>&1
for i in $(seq 1 10); do [ -s /tmp/qa-callback.txt ] && break; sleep 1; done
kill $CBPID 2>/dev/null
URLF=$(head -1 /tmp/qa-callback.txt 2>/dev/null || echo '')
if echo "$URLF" | grep -q '^/cb?code=' && echo "$URLF" | grep -q 'state=st11'; then
  ok "de vuelta en la app: /cb?code=…&state=st11 (capturado por el callback)"
else
  bad "retorno: $URLF"
fi
agent-browser screenshot qa-shots/oidc-02-retorno.png >/dev/null 2>&1
CODE11=$(echo "$URLF" | grep -oE 'code=[A-Za-z0-9_-]+' | cut -d= -f2)
# El secreto no se puede recuperar de la BD (solo hash): rotamos y canjeamos con el nuevo.
HTTP "$BASE/api/admin/aplicaciones" -X PUT -H "Cookie: $CK_O" -H 'Content-Type: application/json' \
  -d "{\"id\":\"$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.oidcClient.findFirst({where:{name:"App Navegador"}}).then(r=>console.log(r.id)).finally(()=>p.$disconnect())')\",\"action\":\"rotate-secret\"}"
CSEC2=$(JGET clientSecret)
CODE=$(TOKEN "$CID2" "$CSEC2" "$CODE11" "$CALLBACK")
[ "$CODE" = 200 ] && ok "el código del navegador canjea tokens (fin del flujo federado)" || bad "token navegador: $CODE"
IT11=$(JGET id_token)
OUT=$(T="$IT11" ISS="$ISS" CID="$CID2" BASE="$BASE" node --input-type=module -e '
const {createRemoteJWKSet, jwtVerify} = await import("jose");
const JWKS = createRemoteJWKSet(new URL(process.env.BASE + "/api/oidc/jwks"));
const {payload} = await jwtVerify(process.env.T, JWKS, {issuer: process.env.ISS, audience: process.env.CID});
console.log([payload.name.startsWith("qausr"), payload.role==="user", payload.nonce==="n-11"].join("|"));')
[ "$OUT" = "true|true|true" ] && ok "id_token del flujo de navegador verificado (usuario, rol, nonce)" || bad "verify navegador: $OUT"

echo "== 12. Aplicaciones conectadas: consentimiento → SSO silencioso → desconectar =="
# App nueva para este ciclo (la de la sección 11 sigue viva para el navegador).
HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' \
  -d '{"name":"App Conectadas","redirectUris":["'"$CALLBACK"'"]}'
CID3=$(JGET app.clientId); CSEC3=$(JGET clientSecret)

# Primera vez: consentimiento explícito (POST authorize) y tokens.
HTTP "$BASE/api/oidc/authorize" -X POST -H "Cookie: $CK_U" -H 'Content-Type: application/json' \
  -d '{"clientId":"'"$CID3"'","redirectUri":"'"$CALLBACK"'","scope":"openid profile","state":"st12"}'
CODE12=$(echo "$(JGET redirect)" | grep -oE 'code=[A-Za-z0-9_-]+' | cut -d= -f2)
C=$(TOKEN "$CID3" "$CSEC3" "$CODE12" "$CALLBACK")
[ "$C" = 200 ] && ok "primera vez: consentimiento y tokens" || bad "consent conectadas: $C"
AT12=$(JGET access_token)

# La lista de «Aplicaciones conectadas» del usuario ya la contiene.
# (El usuario puede tener MÁS apps conectadas por secciones anteriores: se
# comprueba que la nuestra esté, no que sea la única.)
HTTP "$BASE/api/profile/aplicaciones" -H "Cookie: $CK_U"
OUT=$(node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-oidc.json","utf8"));const a=j.apps.find((x)=>x.name==="App Conectadas");console.log([!!a,!!a&&!!a.firstAuthorizedAt,!!a&&!!a.lastAuthorizedAt].join("|"))')
[ "$R_CODE" = 200 ] && [ "$OUT" = "true|true|true" ] && ok "lista de conectadas: app + fechas" || bad "lista conectadas: $R_CODE / $OUT"

# SSO silencioso: GET authorize con sesión y autorización previa → código
# DIRECTO al callback, sin pantalla de consentimiento.
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=$CID3&redirect_uri=$CALLBACK&state=st12b" -H "Cookie: $CK_U"
CODE12B=$(echo "$R_LOC" | grep -oE 'code=[A-Za-z0-9_-]+' | cut -d= -f2)
if [ "$R_CODE" = 302 ] && echo "$R_LOC" | grep -q "^$CALLBACK" && [ -n "$CODE12B" ]; then
  ok "SSO silencioso: código directo sin consentimiento"
else
  bad "SSO silencioso: $R_CODE → $R_LOC"
fi
C=$(TOKEN "$CID3" "$CSEC3" "$CODE12B" "$CALLBACK")
[ "$C" = 200 ] && ok "el código silencioso canjea (autorización renovada)" || bad "token silencioso: $C"

# Desconectar: borra la autorización y revoca los access tokens vivos.
HTTP "$BASE/api/profile/aplicaciones" -X DELETE -H "Cookie: $CK_U" -H 'Content-Type: application/json' \
  -d '{"clientId":"'"$CID3"'"}'
[ "$R_CODE" = 200 ] && ok "desconectar: 200" || bad "desconectar: $R_CODE"
HTTP "$BASE/api/profile/aplicaciones" -H "Cookie: $CK_U"
OUT=$(node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-oidc.json","utf8"));console.log(j.apps.some((x)=>x.name==="App Conectadas"))')
[ "$R_CODE" = 200 ] && [ "$OUT" = "false" ] && ok "«App Conectadas» fuera de la lista" || bad "lista tras desconectar: $R_CODE / $OUT"
C=$(curl -s -o /tmp/qa-oidc.json -w '%{http_code}' "$BASE/api/oidc/userinfo" -H "Authorization: Bearer $AT12")
[ "$C" = 401 ] && ok "los tokens de la app desconectada: 401" || bad "token desconectada: $C"

# Sin autorización previa: vuelve a pedir el consentimiento (como Google).
HTTP "$BASE/api/oidc/authorize?response_type=code&client_id=$CID3&redirect_uri=$CALLBACK&state=st12c" -H "Cookie: $CK_U"
if [ "$R_CODE" = 302 ] && echo "$R_LOC" | grep -q '^'"$BASE"'/autorizar'; then
  ok "tras desconectar: consentimiento de nuevo"
else
  bad "re-consentimiento: $R_CODE → $R_LOC"
fi

# Y el desconectado queda en el historial de la cuenta.
OUT=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.activityLog.count({where:{type:"oidc_disconnect"}}).then(c=>console.log(c>0)).finally(()=>p.$disconnect())')
[ "$OUT" = "true" ] && ok "oidc_disconnect en el historial" || bad "auditoría desconectado: $OUT"

echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
