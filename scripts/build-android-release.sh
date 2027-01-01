#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
sdk_root="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
apk_signer="${sdk_root}/build-tools/35.0.0/apksigner"

python3 "$root/scripts/check-build-security.py"

if [[ -z "${ANDROID_RELEASE_KEYSTORE:-}" ||
      -z "${ANDROID_RELEASE_STORE_PASSWORD:-}" ||
      -z "${ANDROID_RELEASE_KEY_ALIAS:-}" ||
      -z "${ANDROID_RELEASE_KEY_PASSWORD:-}" ]]; then
  printf 'Release signing environment variables are incomplete.\n' >&2
  exit 2
fi

if [[ -z "$sdk_root" || ! -x "$apk_signer" ]]; then
  printf 'Android SDK Build Tools 35.0.0 with apksigner are required.\n' >&2
  exit 2
fi

java_version="$(java -version 2>&1 | sed -n '1s/.*version "\([0-9]*\).*/\1/p')"
if [[ "$java_version" != "21" ]]; then
  printf 'JDK 21 is required; found Java %s.\n' "${java_version:-unknown}" >&2
  exit 2
fi

if [[ ! -f "$ANDROID_RELEASE_KEYSTORE" ]]; then
  printf 'The configured release keystore file was not found.\n' >&2
  exit 2
fi

case "$(realpath -m "$ANDROID_RELEASE_KEYSTORE")" in
  "$root"/*)
    printf 'Keep the release keystore outside the project directory.\n' >&2
    exit 2
    ;;
esac

cd "$root"
export VITE_API_URL="${VITE_API_URL:-https://app-56ada4368fdbfca5.up.railway.app}"
npm ci --no-audit --no-fund
npm run build
npx cap sync android
(
  cd android
  ./gradlew --no-daemon assembleRelease
)

apk="$root/android/app/build/outputs/apk/release/app-release.apk"
if [[ ! -f "$apk" ]]; then
  printf 'Gradle did not produce the expected release APK.\n' >&2
  exit 1
fi
"$apk_signer" verify --verbose --print-certs "$apk"
sha256sum "$apk"
printf 'Release APK: %s\n' "$apk"
