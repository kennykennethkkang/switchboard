#!/bin/bash
# Builds app/ from main.swift. Needs a Mac with the Xcode command line tools. Commit what it makes.
# No .app in the name: macOS would list this copy too, and a click could start it instead of the installed one.
set -euo pipefail
cd "$(dirname "$0")"
work=$(mktemp -d)
app=$work/Switchboard.app
trap 'rm -r "$work"' EXIT
for arch in arm64 x86_64; do swiftc -O -target "$arch-apple-macos11" main.swift -o "$work/$arch"; done
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
lipo -create "$work/arm64" "$work/x86_64" -output "$app/Contents/MacOS/Switchboard"
strip -x "$app/Contents/MacOS/Switchboard"
sips -s format icns ../media/icon.png --out "$app/Contents/Resources/icon.icns" >/dev/null
cat > "$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>com.kennykennethkkang.switchboard.notifier</string>
  <key>CFBundleName</key><string>Switchboard</string>
  <key>CFBundleExecutable</key><string>Switchboard</string>
  <key>CFBundleIconFile</key><string>icon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
  <key>SwitchboardSource</key><string>$(shasum -a 256 main.swift | cut -d' ' -f1)</string>
</dict></plist>
EOF
codesign --force -s - "$app"
rm -rf app
mv "$app" app
