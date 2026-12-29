#!/bin/bash
# Installs the simulator build of the app, gives it sample files and photos, and uses it.
# Build it first: npm run tauri -- ios build --debug --target aarch64-sim
# It works on a simulator of its own, which it deletes afterwards.
set -euo pipefail
cd "$(dirname "$0")"
bundle=com.diskatlas.app
app=$(find ../../src-tauri/gen/apple/build -maxdepth 3 -name '*.app' | head -1)
rm -rf out && mkdir -p out/screenshots

phone=$(xcrun simctl create 'DiskAtlas test' 'iPhone 17')
trap 'xcrun simctl delete "$phone"' EXIT
xcrun simctl bootstatus "$phone" -b > /dev/null
PS4='+ $(date +%T) '; set -x
xcrun simctl install "$phone" "$app"
xcrun simctl addmedia "$phone" ../../docs/screenshots/*.png

files="$(xcrun simctl get_app_container "$phone" "$bundle" data)/Documents"
mkdir -p "$files/Projects/shop"
# A file with real contents: DiskAtlas counts the space a file uses, not the size it claims.
head -c 40000000 /dev/zero > "$files/trip.mp4"
node -e 'process.stdout.write("milk and coffee\n".repeat(125000))' > "$files/notes.txt"
head -c 3000000 /dev/zero > "$files/Projects/shop/plan.bin"

# The first start on a new simulator can take longer than the test waits.
xcrun simctl launch "$phone" "$bundle"
sleep 20
xcrun simctl terminate "$phone" "$bundle"

xcodegen generate --quiet
set +e
xcodebuild test -project AppTests.xcodeproj -scheme AppTests -destination "id=$phone" \
  -derivedDataPath out/build -resultBundlePath out/result.xcresult 2>&1 \
  | grep -E 'Test [Cc]ase|error:|\*\*|XCTAssert'
status=${PIPESTATUS[0]}
set -e

xcrun xcresulttool export attachments --path out/result.xcresult --output-path out/attachments
# The files have random names. The list says what each one shows.
node -e '
  const fs = require("fs");
  for (const test of JSON.parse(fs.readFileSync("out/attachments/manifest.json")))
    for (const shot of test.attachments)
      if (shot.exportedFileName.endsWith(".png"))
        fs.copyFileSync(`out/attachments/${shot.exportedFileName}`,
          `out/screenshots/${test.testIdentifier.match(/test[0-9]/)}-${shot.suggestedHumanReadableName.split("_")[0]}.png`);
'
xcrun simctl spawn "$phone" log show --last 10m --style compact --predicate 'process == "DiskAtlas"' 2>/dev/null \
  | grep -iE 'error|panic|fault' | tail -20 || true
exit "$status"
