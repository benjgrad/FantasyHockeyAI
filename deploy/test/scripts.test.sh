#!/usr/bin/env bash
# Checks of the deploy kit's shell scripts: bash -n on every one, and the CI/CD scripts' own rules
# (executable, strict mode, shellcheck when it is installed; GitHub's runners have it).
# shellcheck disable=SC2016 # single-quoted patterns match a literal $ on purpose
set -uo pipefail
# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"
echo "scripts.test.sh"

all=()
while IFS= read -r f; do all+=("$f"); done < <(find "$KIT" "$REPO/scripts" -name '*.sh' -type f | sort)
for f in "${all[@]}"; do
  check "bash -n ${f#"$REPO"/}" bash -n "$f"
done

# The CI/CD scripts. The older launchers (fha-app.sh, preflight.sh, …) predate shellcheck in CI
# and only get bash -n; bring one in here when it is next changed.
ci=("$REPO/scripts/ci.sh" "$KIT/ci-deploy.sh" "$KIT/lib-deploy.sh" "$KIT/runner-job-started.sh"
  "$KIT/setup-runner.sh")
for f in "${ci[@]}"; do
  check "exists ${f#"$REPO"/}" test -f "$f"
  check "strict mode in ${f#"$REPO"/}" grep -qE '^set -E?euo pipefail$' "$f"
done
for f in "$REPO/scripts/ci.sh" "$KIT/ci-deploy.sh" "$KIT/runner-job-started.sh" "$KIT/setup-runner.sh"; do
  check "executable ${f#"$REPO"/}" test -x "$f"
done

# setup-runner.sh is run by hand on gradyserver; here only its argument guard runs (it installs
# and registers nothing before that check).
out="$("$KIT/setup-runner.sh" --help 2>&1)"
code=$?
check "setup-runner.sh: an argument is a usage error (exit $code)" test "$code" -eq 2
check "setup-runner.sh: prints usage" has "$out" '^usage: '
check "setup-runner.sh installs the hook from this repo" grep -qF 'HOOK_SRC="$HERE/runner-job-started.sh"' "$KIT/setup-runner.sh"
check "setup-runner.sh registers the label the workflow targets" grep -qE '^NAME=gradyserver-fha$' "$KIT/setup-runner.sh"

# Runs without shellcheck, so a laptop catches what failed main's first CI run: a comment that
# starts with the linter's name after a command is read as a directive and is a parse error
# (SC1126), which fails CI's shellcheck step but nothing local. The pattern is built in two
# parts so this line doesn't match itself.
directive="#[[:space:]]*""shellcheck"
for f in "${ci[@]}" "$KIT"/test/*.sh; do
  check "no trailing directive comment in ${f#"$REPO"/}" \
    lacks "$(cat "$f")" "^[[:space:]]*[^#[:space:]].*${directive}"
done

# Every nginx site serves certbot's challenge over plain HTTP. A port-80 block that redirects
# everything to HTTPS breaks webroot renewal: hockey's and draft's certificates expired that way
# in December 2026 (D-049). The 80 block is the first server block in each file.
for f in "$KIT"/*.gradyserver.com.conf "$KIT"/app.nginx.conf.example; do
  port80="$(awk '/listen 80;/{on=1} on{print} on&&/^}/{exit}' "$f")"
  check "port 80 serves the ACME challenge in ${f#"$REPO"/}" \
    has "$port80" 'location /\.well-known/acme-challenge/ \{ root /var/www/html; \}'
  check "port 80 does not redirect the challenge in ${f#"$REPO"/}" \
    lacks "$port80" '^    return 301'
done
check "setup-nginx.sh installs a reload hook for renewals" \
  grep -qF '/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh' "$KIT/setup-nginx.sh"
check "setup-nginx.sh proves renewal with a dry run" \
  grep -qF -- '--dry-run' "$KIT/setup-nginx.sh"

if command -v shellcheck >/dev/null; then
  for f in "${ci[@]}" "$KIT"/test/*.sh; do
    # Not `check`: a failure prints shellcheck's findings, so a CI log says what to fix.
    # -P SCRIPTDIR: `# shellcheck source=lib.sh` resolves next to the script, from any cwd.
    if sc_out="$(shellcheck -x -P SCRIPTDIR -S warning "$f" 2>&1)"; then
      pass "shellcheck ${f#"$REPO"/}"
    else
      failed "shellcheck ${f#"$REPO"/}"
      # shellcheck disable=SC2001 # prefixes every line; ${var//…} can't anchor at line starts
      sed 's/^/        /' <<<"$sc_out"
    fi
  done
else
  echo "  skip  shellcheck (not installed)"
fi

finish
