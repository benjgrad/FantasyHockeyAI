# "Server down" / "the chat is not responsive", 2026-12-28

Ticket "Server down" (conductor a8d4d6eb). Ben: "The chat is not responsive". Checked on
gradyserver on 2026-12-29 at about 04:10 UTC, read-only: no restart, no edit of the production
checkout, the database opened with `mode=ro`.

## Finding: the TLS certificate expired

```
$ echo | openssl s_client -connect hockey.gradyserver.com:443 -servername hockey.gradyserver.com \
    | openssl x509 -noout -dates
notBefore=Sep 30 01:23:42 2026 GMT
notAfter=Dec 29 01:23:41 2026 GMT
$ curl -sv https://hockey.gradyserver.com/api/health
* SSL certificate problem: certificate has expired
```

- **hockey.gradyserver.com expired 2026-12-29 01:23 UTC** (2026-12-28 20:23 Eastern). Browsers
  refuse the site, the PWA's fetches and the chat stream fail, and the chat "does nothing".
- draft.gradyserver.com (the draft board, also from this repo) expired 2026-12-23 18:48 UTC.
- The other gradyserver sites (`os.`, the apex) were renewed in December and are fine.

**Why it never renewed.** `/etc/letsencrypt/renewal/hockey.gradyserver.com.conf` uses the webroot
authenticator (`/var/www/html`) with certbot's default `renew_before_expiry` of 30 days, and
`certbot.timer` runs twice a day. So renewal has been attempted since about 2026-11-29. The
challenge is fetched over plain HTTP at `/.well-known/acme-challenge/<token>`. The site
`deploy/setup-nginx.sh` installs (`deploy/hockey.gradyserver.com.conf`, identical to the live
`/etc/nginx/sites-available/hockey.gradyserver.com.conf`) answers *every* port-80 request with
`return 301 https://…`:

```
$ curl -s -o /dev/null -w "%{http_code} %{redirect_url}\n" \
    http://hockey.gradyserver.com/.well-known/acme-challenge/probe
301 https://hockey.gradyserver.com/.well-known/acme-challenge/probe
```

Let's Encrypt follows the redirect to HTTPS, where `location /` proxies to the app, which 404s
the token, so every renewal failed. `setup-nginx.sh` served the challenge only in the temporary
plain-HTTP config it used for *first* issuance, then installed the permanent config without it.
The sites that renew (`os.`, `pantry.`, `conductor.`) all serve
`location /.well-known/acme-challenge/` on port 80. No renewal hook reloaded nginx either.
(certbot's log, `/var/log/letsencrypt/`, is root-only and was not read.)

## The server itself was healthy

- `fha-app` has run at `4cd3a30` (current `main`) since 2026-12-22 11:09 Eastern
  (`=== fha-app starting … at 4cd3a30 ===` in `data/app.log`). Daemon pulls succeeded on 12-28.
- Chat works server-side. At 04:07:44 UTC Ben's message ("Chychrun is healthy now. Who should I
  drop?") started turn `2897c6a0`, made three model calls (`llm_usage`) and finished `done` at
  04:08:20 (`chat_turns`; `POST /api/chat 200 35181ms` in the log).
- `chat_turns` had no stuck `running` row. The turns before that one finished on 12-21.

## What the planning step suspected, and why it was hardened anyway

Before Ben's SSL hint, the log showed no `POST /api/chat` after the 12-22 restart. The planning
step read that as a turn possibly stuck `running`, which would make the client's Send silently
do nothing (`useChatTurns.ts`: `send` returns false while a reply streams). That was not the
cause: Ben simply hadn't chatted between 12-22 and 12-28. But the review found real gaps that
would make such a failure invisible, so they are fixed in the same change (D-049):

- Nothing bounded a turn. A tool or model call that never settled would hold the conversation's
  one running turn forever. Turns now end at 10 minutes with `turn_timeout`.
- The access log was written only on `finish`, so a hung or abandoned request left no line.
  Abandoned requests now log `aborted`, and turns log their start and end.
- Enter while a reply ran did nothing visible. The composer now says why and keeps the text.

## Remedy

The immediate remedy needs root on gradyserver: install the fixed site config and renew.
`sudo ./deploy/setup-nginx.sh hockey.gradyserver.com` (and `draft.gradyserver.com`) from the
production checkout once this change is merged. The script now renews a due certificate,
installs `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh` and fails loudly unless
`certbot renew --dry-run` succeeds. `deploy/test/scripts.test.sh` checks every site config serves
the challenge on port 80.
