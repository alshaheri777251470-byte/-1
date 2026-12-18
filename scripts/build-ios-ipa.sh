#!/usr/bin/env bash
set -euo pipefail

echo "=== بناء حزمة الويب ومزامنة Capacitor iOS ==="
npm run build
npx cap sync ios

echo "=== تثبيت حزم CocoaPods ==="
pushd ios/App >/dev/null
pod install
popd >/dev/null

rm -rf build/Mortakiz.xcarchive build/ipa
mkdir -p build/ipa

if [ "${1:-}" = "--signed" ]; then
  echo "=== أرشفة وتصدير ملف .ipa الموقّع ==="
  xcodebuild \
    -workspace ios/App/App.xcworkspace \
    -scheme App \
    -configuration Release \
    -sdk iphoneos \
    -archivePath build/Mortakiz.xcarchive \
    archive

  xcodebuild \
    -exportArchive \
    -archivePath build/Mortakiz.xcarchive \
    -exportPath build/ipa \
    -exportOptionsPlist ios/App/ExportOptions.plist
  echo "=== تم إنشاء ملف IPA الموقّع داخل المجلد: build/ipa ==="
else
  echo "=== بناء وتغليف ملف .ipa للتثبيت الجانبي (Sideload / AltStore / Sideloadly) ==="
  xcodebuild \
    -workspace ios/App/App.xcworkspace \
    -scheme App \
    -configuration Release \
    -sdk iphoneos \
    -destination 'generic/platform=iOS' \
    -archivePath build/Mortakiz.xcarchive \
    CODE_SIGN_IDENTITY="" \
    CODE_SIGNING_REQUIRED=NO \
    CODE_SIGNING_ALLOWED=NO \
    archive

  mkdir -p build/ipa/Payload
  cp -R build/Mortakiz.xcarchive/Products/Applications/App.app build/ipa/Payload/App.app
  (cd build/ipa && zip -qry ../Mortakiz-iOS.ipa Payload)
  echo "=== تم إنشاء ملف IPA بنجاح: build/Mortakiz-iOS.ipa ==="
fi
