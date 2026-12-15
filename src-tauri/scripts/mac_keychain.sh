#!/usr/bin/env bash
# A keychain of its own for signing the Mac app with the self-signed certificate (the release workflow, update_test.py).
#
#   mac_keychain.sh setup <cert.p12> <password> <keychain file>   imports the certificate, puts the keychain first in the
#                                                                search list, so `codesign -s "<name>"` finds it
#   mac_keychain.sh teardown <keychain file>                      puts the search list back as it was and deletes the keychain
#
# Nothing else of the person's keychains is read or changed.
set -euo pipefail
cmd="${1:?setup or teardown}"
case "$cmd" in
  setup)
    p12="${2:?cert.p12}"; pw="${3:?password}"; kc="${4:?keychain file}"
    [[ ! -e "$kc" ]] || { echo "$kc exists already" >&2; exit 1; }
    security list-keychains -d user | sed -e 's/^[[:space:]]*"//' -e 's/"$//' > "$kc.list"
    kcpw="$(uuidgen)"
    security create-keychain -p "$kcpw" "$kc"
    security set-keychain-settings -t 3600 -u "$kc"
    security unlock-keychain -p "$kcpw" "$kc"
    security import "$p12" -k "$kc" -P "$pw" -T /usr/bin/codesign -T /usr/bin/security >/dev/null
    security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$kcpw" "$kc" >/dev/null
    # shellcheck disable=SC2046
    security list-keychains -d user -s "$kc" $(cat "$kc.list")
    ;;
  teardown)
    kc="${2:?keychain file}"
    if [[ -f "$kc.list" ]]; then
      # shellcheck disable=SC2046
      security list-keychains -d user -s $(cat "$kc.list")
    fi
    security delete-keychain "$kc" 2>/dev/null || true
    rm -f "$kc.list"
    ;;
  *) echo "setup or teardown" >&2; exit 1 ;;
esac
