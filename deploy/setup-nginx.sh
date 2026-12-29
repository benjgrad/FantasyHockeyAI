#!/usr/bin/env bash
# Publish a site from deploy/<host>.conf: the app at hockey.gradyserver.com, or the draft board.
#
# Run with sudo. It installs the site config, obtains or renews the certificate, installs a
# reload-nginx renewal hook, proves renewal works with a dry run, and reloads nginx.
# Everything is idempotent: re-running it is safe.
#
#   sudo ./deploy/setup-nginx.sh hockey.gradyserver.com    # the app (fha-app.service)
#   sudo ./deploy/setup-nginx.sh draft.gradyserver.com     # the draft board (fha-web.service)
set -euo pipefail

HOSTNAME_FQDN="${1:-hockey.gradyserver.com}"
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SITE_SRC="$REPO/deploy/$HOSTNAME_FQDN.conf"
[ -f "$SITE_SRC" ] || { echo "no site config at $SITE_SRC" >&2; exit 1; }
SITE_DST="/etc/nginx/sites-available/$HOSTNAME_FQDN.conf"

[ "$(id -u)" -eq 0 ] || { echo "run with sudo" >&2; exit 1; }
command -v certbot >/dev/null || { echo "certbot not installed" >&2; exit 1; }

echo "1/4  installing $SITE_DST"
install -m 0644 "$SITE_SRC" "$SITE_DST"
ln -sfn "$SITE_DST" "/etc/nginx/sites-enabled/$HOSTNAME_FQDN.conf"

if [ ! -d "/etc/letsencrypt/live/$HOSTNAME_FQDN" ]; then
  echo "2/4  obtaining a certificate (the TLS block is commented out until it exists)"
  # nginx cannot start referencing a certificate that does not exist yet, so serve plain HTTP
  # for the challenge first, then restore the real config.
  cp "$SITE_DST" "$SITE_DST.pending"
  cat > "$SITE_DST" <<PLAIN
server {
    listen 80;
    server_name $HOSTNAME_FQDN;
    location /.well-known/acme-challenge/ { root /var/www/html; }
    location / { return 404; }
}
PLAIN
  nginx -t && systemctl reload nginx
  certbot certonly --webroot -w /var/www/html -d "$HOSTNAME_FQDN" --non-interactive --agree-tos \
    --register-unsafely-without-email || {
      echo "certbot failed; restoring config" >&2; mv "$SITE_DST.pending" "$SITE_DST"; exit 1; }
  mv "$SITE_DST.pending" "$SITE_DST"
else
  echo "2/4  certificate already present"
fi

echo "3/4  testing the nginx configuration"
nginx -t

echo "4/4  reloading nginx"
systemctl reload nginx

# Renewal must keep working long after this script ran. certbot.timer renews over the port-80
# challenge path the site serves; nginx only picks up a renewed certificate on a reload, so a
# deploy hook does that. Then a dry run proves renewal works now, while someone is watching,
# instead of failing silently until the certificate expires (D-049).
HOOK=/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh
if [ ! -x "$HOOK" ]; then
  echo "     installing $HOOK"
  install -d -m 0755 "$(dirname "$HOOK")"
  printf '#!/bin/sh\n# Installed by FantasyHockeyAI deploy/setup-nginx.sh: serve renewed certificates.\nsystemctl reload nginx\n' >"$HOOK"
  chmod 0755 "$HOOK"
fi
# A certificate that is due (or already expired) renews now; one that is not stays as it is.
certbot renew --cert-name "$HOSTNAME_FQDN" --non-interactive
echo "     checking that renewal works (dry run)"
certbot renew --cert-name "$HOSTNAME_FQDN" --dry-run --non-interactive || {
  echo "!!   renewal dry run failed: the certificate will expire. Check the port-80 block serves" >&2
  echo "     /.well-known/acme-challenge/ from /var/www/html." >&2
  exit 1
}
systemctl reload nginx
echo
echo "Done. https://$HOSTNAME_FQDN"
echo "The app runs as your user, not root: systemctl --user status fha-app (or fha-web for the draft board)"
