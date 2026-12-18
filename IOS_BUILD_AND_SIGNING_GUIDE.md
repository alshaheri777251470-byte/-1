# دليل البناء والتوقيع والتثبيت الخاص على الآيفون — نظام مرتكز (iOS)

هذا الدليل يوضح الخطوات العملية لبناء مشروع **نظام مرتكز** (`com.mortakiz.uzlah.app`) وتوقيعه وتثبيته بشكل خاص على جهاز الآيفون الشخصي دون نشره في App Store أو Google Play، مع الحفاظ الكامل على قاعدة البيانات المحلية (`SQLite`) وسلسلة المفاتيح (`Keychain`) ومجلدات الحماية الداخلية (`iOS Sandbox`).

---

## 1. البنية الأصلية للتطبيق (استقلال كامل عن Safari)

عند تشغيل التطبيق كحزمة iOS عبر Capacitor:
- **قاعدة البيانات (`SQLite`)**: تُحفظ في `Library/CapacitorDatabase/mortakiz_vault` عبر `@capacitor-community/sqlite` مع تفعيل التشفير ومفاتيح المفهرسات والعمليات الاسترجاعية (`wal_pending_ops`) وترقيم الإصدارات (`schema_migrations`).
- **نظام الملفات الخاص (`Directory.Data`)**: تُحفظ جميع الصور والمستندات وملفات PDF والمرفقات والتقارير والنسخ الاحتياطية داخل المسار المحمي:
  - `Documents/mortakiz_vault/images`
  - `Documents/mortakiz_vault/documents`
  - `Documents/mortakiz_vault/pdfs`
  - `Documents/mortakiz_vault/attachments`
  - `Documents/mortakiz_vault/reports`
  - `Documents/mortakiz_vault/backups`
  مع تفعيل الحماية الكاملة `NSFileProtectionComplete` وإلغاء الاعتماد على مجلد تنزيلات Safari.
- **سلسلة المفاتيح والمقاييس الحيوية (`Keychain + Face ID / Touch ID`)**: تُحفظ مفاتيح التشفير (`mortakiz_kc_salt_v1`, `mortakiz_kc_verifier_v2`, `mortakiz_kc_sqlite_secret_v1`, `mortakiz_kc_biometric_vault_secret_v1`) داخل iOS Keychain عبر إضافة Swift الأصلية `MortakizNativeVaultPlugin.swift` و`LocalAuthentication`.

---

## 2. متطلبات التوقيع والتثبيت الخاص (Personal Sideloading)

لتثبيت التطبيق على الآيفون الشخصي دون متجر App Store:

### الخيار أ: التثبيت المباشر بحساب Apple ID شخصي مجاني (الأسهل)
- لا يتطلب اشتراك Apple Developer مدفوع.
- يتم التوقيع التلقائي (`Automatically manage signing`) من Xcode مباشرةً عبر كابل USB.
- **ملاحظة**: الشهادات المجانية تتجدد كل **7 أيام**؛ عند إعادة التوقيع وتثبيت نفس المعرّف `com.mortakiz.uzlah.app` فوق التطبيق المثبت **لا تُحذف** قاعدة بيانات SQLite أو Keychain أو الملفات الداخلية طالما لم تقم بحذف التطبيق يدوياً من الآيفون.

### الخيار ب: التثبيت عبر حساب Apple Developer السنوي (99$)
- صالح لمدة **سنة كاملة** (Development أو Ad-Hoc عبر `ios/App/ExportOptions.plist`).
- يدعم التصدير كملف `.ipa` وتثبيته عبر Xcode Devices أو Apple Configurator 2 على الأجهزة المسجل معرّفها (UDID).

---

## 3. خطوات البناء على جهاز Mac

> تتطلب هذه الخطوات جهاز **macOS** مع تثبيت **Xcode 15+** و**Node.js 20+** و**CocoaPods**.

### الخطوة 1: تجهيز الاعتماديات وبناء الواجهة ومزامنة Capacitor
```bash
npm install
npm run build
npx cap sync ios
```

### الخطوة 2: تثبيت حزم CocoaPods الأصلية لـ iOS
```bash
cd ios/App
pod install
```
*(إذا لم يكن CocoaPods مثبتاً: `brew install cocoapods`)*

### الخطوة 3: فتح المشروع في Xcode وإعداد التوقيع
```bash
open ios/App/App.xcworkspace
```
داخل Xcode:
1. اختر الهدف **App** من شريط المشروع الأيسر، ثم انتقل إلى تبويب **Signing & Capabilities**.
2. فعّل خيار **Automatically manage signing**.
3. اختر فريقك الشخصي من قائمة **Team** (أضف حساب Apple ID الخاص بك من `Xcode > Settings > Accounts` إن لم يظهر).
4. تأكد من أن **Bundle Identifier** مضبوط على معرف فريد خاص بك (الافتراضي: `com.mortakiz.uzlah.app`، ويمكن تغييره إذا كان محجوزاً).
5. تأكد من وجود الصلاحيات في `App.entitlements`:
   - `Keychain Sharing` (إن رُغبت مشاركة مجموعات السلسلة لاحقاً) و`Data Protection` (`NSFileProtectionComplete`).
6. أوصل الآيفون بكابل USB، اختر جهازك من قائمة الأجهزة في أعلى Xcode، ثم اضغط **Run (Cmd + R)** لبناء التطبيق وتثبيته مباشرة على جهازك.

### الخطوة 4: تصدير ملف `.ipa` (تلقائياً عبر GitHub Actions أو محلياً على Mac)
- **البناء السحابي التلقائي لملف `.ipa` (بدون جهاز Mac)**: تم إضافة ملف سير العمل `/.github/workflows/build-ios-ipa.yml`؛ عند رفع المشروع إلى مستودع GitHub وتشغيل الـ Workflow يدوياً (`Actions > Build iOS IPA`) على خادم `macos-latest` سيتم توليد وتحميل ملف `Mortakiz-iOS-Sideloadable.ipa` جاهزاً للتثبيت على الآيفون عبر **Sideloadly** أو **AltStore** أو **Xcode** (أو `.ipa` موقّع عند إضافة شهادات التوقيع في Secrets).
- **أو محلياً على Mac بأمر واحد**:
```bash
chmod +x scripts/build-ios-ipa.sh
./scripts/build-ios-ipa.sh
```
*(أو `./scripts/build-ios-ipa.sh --signed` لتصدير `.ipa` موقّع عبر `/ios/App/ExportOptions.plist`)*.

---

## 4. الحفاظ على البيانات عند تحديث التطبيق مستقبلاً

عند صدور تحديث جديد لـ **نظام مرتكز**:
1. لا تقم بحذف التطبيق من شاشة الآيفون.
2. نفّذ على جهاز Mac:
   ```bash
   npm run build && npx cap sync ios
   ```
3. ثبّت الإصدار الجديد من Xcode فوق الإصدار الحالي بنفس `Bundle Identifier` (`com.mortakiz.uzlah.app`).
4. سيحافظ نظام iOS تلقائياً على قاعدة بيانات SQLite ومجلد `mortakiz_vault` وعناصر Keychain، كما سيعمل `SQLITE_SCHEMA_VERSION` على تطبيق أي ترقيات مستقبلية للجدول بأمان دون فقدان أي سجل.

---

## 5. إعداد النسخ الاحتياطي السحابي عبر Google Drive (اختياري)

يدعم التطبيق الآن رفع وتنزيل النسخ الاحتياطية المشفرة (`.zip` / `.json`) عبر Google Drive بنطاق صلاحية محصور بالتطبيق فقط (`https://www.googleapis.com/auth/drive.file`).
- لم تنجح أداة تهيئة OAuth التلقائية في بيئة المنصة لهذا المشروع (`Request contains an invalid argument`)، لذا لتفعيل زر تسجيل الدخول بـ Google Drive في بيئة الإنتاج أو البناء الشخصي أضف معرّف العميل العام في `.env` (أو `.env.local`):
  ```env
  VITE_GOOGLE_CLIENT_ID="YOUR_GOOGLE_OAUTH_CLIENT_ID.apps.googleusercontent.com"
  ```
  أو أضف إعدادات تطبيق الويب في Firebase عبر متغيرات `VITE_FIREBASE_*` الموثقة في `.env.example`.
- في حال عدم تفعيل Google Drive يواصل التطبيق عمله الكامل 100% محلياً دون إنترنت، مع توفر النسخ الاحتياطي المشفر والمشاركة عبر قائمة المشاركة الأصلية في iOS (`UIActivityViewController`).
