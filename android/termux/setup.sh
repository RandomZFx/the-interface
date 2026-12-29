#!/data/data/com.termux/files/usr/bin/sh
# Runs The Interface's server on the Android tablet itself, inside Termux. See ../README.md.
# Run from a copy of the repository on the tablet:  sh android/termux/setup.sh [--lan]
# --lan lets phones and other screens on the home network reach it too.
set -eu

BUN_VERSION=1.5.0
REPO=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
BUN="$HOME/.bun/bin/bun"
HOST=127.0.0.1
[ "${1:-}" = "--lan" ] && HOST=0.0.0.0

case "$REPO" in
  /sdcard/*|/storage/*) echo "Copy the repository into Termux's home first (shared storage cannot run it)."; exit 1 ;;
esac
case "$(uname -m)" in
  aarch64) BUILD=bun-linux-aarch64-android ;;
  x86_64) BUILD=bun-linux-x64-android-baseline ;;
  *) echo "Bun needs a 64-bit tablet; this one is $(uname -m)."; exit 1 ;;
esac

pkg install -y curl unzip

if ! "$BUN" --version 2>/dev/null | grep -qx "$BUN_VERSION"; then
  tmp=$(mktemp -d)
  base="https://github.com/oven-sh/bun/releases/download/bun-v$BUN_VERSION"
  curl -fL -o "$tmp/$BUILD.zip" "$base/$BUILD.zip"
  curl -fL -o "$tmp/SHASUMS256.txt" "$base/SHASUMS256.txt"
  (cd "$tmp" && grep " $BUILD.zip\$" SHASUMS256.txt | sha256sum -c -)
  unzip -q "$tmp/$BUILD.zip" -d "$tmp"
  mkdir -p "$HOME/.bun/bin"
  cp "$tmp/$BUILD/bun" "$BUN"
  chmod 700 "$BUN"
  rm -rf "$tmp"
fi

cd "$REPO"
# Android forbids the hard links Bun would otherwise make.
"$BUN" install --frozen-lockfile --backend=copyfile
# A client/dist copied from a computer is used as it is.
[ -f client/dist/index.html ] || "$BUN" --bun x vite build
[ -f var/burrow.sqlite ] || "$BUN" run seed

cat > "$HOME/interface-server.sh" <<EOF
#!/data/data/com.termux/files/usr/bin/sh
termux-wake-lock
cd "$REPO" && BURROW_HOST=$HOST exec "$BUN" server/index.ts
EOF
chmod 700 "$HOME/interface-server.sh"
# Run by the Termux:Boot app, if it is installed, after the tablet restarts.
mkdir -p "$HOME/.termux/boot"
cp "$HOME/interface-server.sh" "$HOME/.termux/boot/interface-server.sh"

echo
echo "Start the server:  ~/interface-server.sh"
echo "Then in the tablet app, the server address is 127.0.0.1"
