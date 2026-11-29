#!/usr/bin/env bash
# Publica el panel en un subdominio con https usando la API de Nginx Proxy Manager.
# Uso: NPM_EMAIL=... NPM_CLAVE=... scripts/publicar-npm.sh belots.midominio.com [ip-del-servidor]
# Requisitos: registro DNS A del subdominio apuntando al servidor, y el contenedor `belots`
# en la red de NPM. No toca ningún otro host.
set -euo pipefail
DOMINIO="${1:?Falta el dominio}"
IP_ESPERADA="${2:-}"
NPM="${NPM_API:-http://127.0.0.1:81/api}"
: "${NPM_EMAIL:?Falta NPM_EMAIL}" "${NPM_CLAVE:?Falta NPM_CLAVE}"

IP=$(dig +short @1.1.1.1 "$DOMINIO" A | tail -1)
if [ -z "$IP" ]; then echo "El dominio $DOMINIO todavía no tiene registro DNS A. Créalo y vuelve a correr esto."; exit 1; fi
if [ -n "$IP_ESPERADA" ] && [ "$IP" != "$IP_ESPERADA" ]; then echo "El DNS apunta a $IP, no a $IP_ESPERADA."; exit 1; fi

TOKEN=$(jq -n --arg i "$NPM_EMAIL" --arg s "$NPM_CLAVE" '{identity:$i, secret:$s}' \
  | curl -sf -X POST "$NPM/tokens" -H 'Content-Type: application/json' -d @- | jq -r .token)
AUTH=(-H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json')

if curl -sf "${AUTH[@]}" "$NPM/nginx/proxy-hosts" | jq -e --arg d "$DOMINIO" '.[] | select(.domain_names | index($d))' >/dev/null; then
  echo "Ya existe un proxy host para $DOMINIO. No hago nada."; exit 0
fi

CERT=$(jq -n --arg d "$DOMINIO" '{provider:"letsencrypt", nice_name:$d, domain_names:[$d], meta:{dns_challenge:false}}' \
  | curl -sf -X POST "$NPM/nginx/certificates" "${AUTH[@]}" -d @- | jq -r .id)
echo "Certificado $CERT"

jq -n --arg d "$DOMINIO" --argjson c "$CERT" '{
  domain_names:[$d], forward_scheme:"http", forward_host:"belots", forward_port:3000,
  certificate_id:$c, ssl_forced:true, http2_support:true, block_exploits:true,
  allow_websocket_upgrade:true, access_list_id:0, caching_enabled:false, hsts_enabled:false,
  advanced_config:"proxy_buffering off;\nproxy_read_timeout 3600s;", locations:[], meta:{}
}' | curl -sf -X POST "$NPM/nginx/proxy-hosts" "${AUTH[@]}" -d @- | jq '{id, domain_names, enabled}'

sleep 3
curl -s -o /dev/null -w "https://$DOMINIO/salud -> %{http_code}\n" "https://$DOMINIO/salud"
