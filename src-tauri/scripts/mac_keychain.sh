#!/usr/bin/env bash
# A keychain of its own for signing the Mac app with the self-signed certificate (the release workflow, update_test.py).
#
#   mac_keychain.sh setup <cert.p12> <keychain file>              imports the certificate, puts the keychain first in the
#                                                                search list, so `codesign -s "<name>"` finds it;
#                                                                the p12's password is read from $CERT_PASSWORD
#   mac_keychain.sh teardown <keychain file>                      puts the search list back as it was and deletes the keychain
#
# Nothing else of the person's keychains is read or changed. The keychain's own password is a random one that only
# lives in this script's command lines for a moment (the keychain is deleted at the end); the p12's password never is.
set -euo pipefail
cmd="${1:?setup or teardown}"
case "$cmd" in
  setup)
    p12="${2:?cert.p12}"; kc="${3:?keychain file}"; : "${CERT_PASSWORD:?set CERT_PASSWORD to the p12 password}"
    [[ ! -e "$kc" ]] || { echo "$kc exists already" >&2; exit 1; }
    security list-keychains -d user | sed -e 's/^[[:space:]]*"//' -e 's/"$//' > "$kc.list"   # one path per line
    kcpw="$(uuidgen)"
    security create-keychain -p "$kcpw" "$kc"
    security set-keychain-settings -t 3600 -u "$kc"
    security unlock-keychain -p "$kcpw" "$kc"
    # (security has no way to read the password from the environment; it is on this one command line for a moment)
    security import "$p12" -k "$kc" -P "$CERT_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security >/dev/null
    security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$kcpw" "$kc" >/dev/null
    list=()
    while IFS= read -r l; do list+=("$l"); done < "$kc.list"       # (macOS's bash 3.2 has no mapfile)
    security list-keychains -d user -s "$kc" "${list[@]}"
    ;;
  teardown)
    kc="${2:?keychain file}"
    if [[ -f "$kc.list" ]]; then
      list=()
      while IFS= read -r l; do list+=("$l"); done < "$kc.list"
      security list-keychains -d user -s "${list[@]}"
    fi
    security delete-keychain "$kc" 2>/dev/null || true
    rm -f "$kc.list"
    ;;
  *) echo "setup or teardown" >&2; exit 1 ;;
esac
