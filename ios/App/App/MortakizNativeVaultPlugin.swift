import Foundation
import Capacitor
import Security
import LocalAuthentication
import UIKit

@objc(MortakizNativeVaultPlugin)
public class MortakizNativeVaultPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MortakizNativeVaultPlugin"
    public let jsName = "MortakizNativeVault"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setKeychainItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getKeychainItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteKeychainItem", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setNativePref", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getNativePref", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteNativePref", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "isBiometricAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "authenticateWithBiometrics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getSandboxDiagnostics", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareFileFromSandbox", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareText", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "triggerHaptic", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openExternalUrl", returnType: CAPPluginReturnPromise)
    ]

    private let keychainService = "com.mortakiz.uzlah.app.keychain"
    private let prefsPrefix = "mortakiz_native_pref_"

    override public func load() {
        super.load()
        hardenSandboxDirectories()
    }

    /// Ensures iOS hardware Data Protection (NSFileProtectionCompleteUnlessOpen) is enforced
    /// on the private SQLite directory and internal vault file storage directory.
    private func hardenSandboxDirectories() {
        let fm = FileManager.default
        let libraryDir = fm.urls(for: .libraryDirectory, in: .userDomainMask).first
        let docsDir = fm.urls(for: .documentDirectory, in: .userDomainMask).first

        let targets = [
            libraryDir?.appendingPathComponent("CapacitorDatabase"),
            docsDir?.appendingPathComponent("mortakiz_vault")
        ].compactMap { $0 }

        for dirUrl in targets {
            if !fm.fileExists(atPath: dirUrl.path) {
                try? fm.createDirectory(at: dirUrl, withIntermediateDirectories: true, attributes: [
                    .protectionKey: FileProtectionType.completeUnlessOpen
                ])
            } else {
                try? fm.setAttributes([
                    .protectionKey: FileProtectionType.completeUnlessOpen
                ], ofItemAtPath: dirUrl.path)
            }
        }
    }

    @objc func setKeychainItem(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty,
              let value = call.getString("value") else {
            call.reject("Missing key or value")
            return
        }

        guard let data = value.data(using: .utf8) else {
            call.reject("Invalid UTF-8 value")
            return
        }

        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: key
        ]

        let attributes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        ]

        let status: OSStatus
        let existingStatus = SecItemCopyMatching(query as CFDictionary, nil)
        if existingStatus == errSecSuccess {
            status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        } else {
            var newItem = query
            newItem[kSecValueData as String] = data
            newItem[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            status = SecItemAdd(newItem as CFDictionary, nil)
        }

        if status == errSecSuccess {
            call.resolve(["ok": true])
        } else {
            call.reject("Keychain write failed with status: \(status)")
        }
    }

    @objc func getKeychainItem(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("Missing key")
            return
        }

        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: key,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne
        ]

        var result: AnyObject?
        let status = SecItemCopyMatching(query as CFDictionary, &result)

        if status == errSecItemNotFound {
            call.resolve(["value": NSNull()])
            return
        }

        if status == errSecSuccess,
           let data = result as? Data,
           let str = String(data: data, encoding: .utf8) {
            call.resolve(["value": str])
        } else {
            call.reject("Keychain read failed with status: \(status)")
        }
    }

    @objc func deleteKeychainItem(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("Missing key")
            return
        }

        let query: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: key
        ]

        let status = SecItemDelete(query as CFDictionary)
        if status == errSecSuccess || status == errSecItemNotFound {
            call.resolve(["ok": true])
        } else {
            call.reject("Keychain delete failed with status: \(status)")
        }
    }

    @objc func setNativePref(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty,
              let value = call.getString("value") else {
            call.reject("Missing key or value")
            return
        }
        UserDefaults.standard.set(value, forKey: prefsPrefix + key)
        call.resolve(["ok": true])
    }

    @objc func getNativePref(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("Missing key")
            return
        }
        if let value = UserDefaults.standard.string(forKey: prefsPrefix + key) {
            call.resolve(["value": value])
        } else {
            call.resolve(["value": NSNull()])
        }
    }

    @objc func deleteNativePref(_ call: CAPPluginCall) {
        guard let key = call.getString("key"), !key.isEmpty else {
            call.reject("Missing key")
            return
        }
        UserDefaults.standard.removeObject(forKey: prefsPrefix + key)
        call.resolve(["ok": true])
    }

    @objc func isBiometricAvailable(_ call: CAPPluginCall) {
        let context = LAContext()
        var error: NSError?
        let canEvaluate = context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
        let biometryName: String
        switch context.biometryType {
        case .faceID:
            biometryName = "faceID"
        case .touchID:
            biometryName = "touchID"
        case .opticID:
            biometryName = "opticID"
        default:
            biometryName = "none"
        }

        call.resolve([
            "available": canEvaluate,
            "biometryType": biometryName,
            "reason": error?.localizedDescription ?? ""
        ])
    }

    @objc func authenticateWithBiometrics(_ call: CAPPluginCall) {
        let reason = call.getString("reason") ?? "التحقق من هوية مالك نظام مرتكز"
        let context = LAContext()
        context.localizedCancelTitle = "إلغاء"
        context.localizedFallbackTitle = "استخدام رمز PIN"

        var authError: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &authError) else {
            call.resolve([
                "ok": false,
                "error": authError?.localizedDescription ?? "Face ID / Touch ID غير متاح على هذا الجهاز"
            ])
            return
        }

        context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason) { success, evalError in
            DispatchQueue.main.async {
                if success {
                    call.resolve(["ok": true])
                } else {
                    call.resolve([
                        "ok": false,
                        "error": evalError?.localizedDescription ?? "فشل التحقق بالبصمة الحيوية"
                    ])
                }
            }
        }
    }

    @objc func getSandboxDiagnostics(_ call: CAPPluginCall) {
        hardenSandboxDirectories()
        let fm = FileManager.default
        let libraryDir = fm.urls(for: .libraryDirectory, in: .userDomainMask).first
        let docsDir = fm.urls(for: .documentDirectory, in: .userDomainMask).first

        let dbPath = libraryDir?.appendingPathComponent("CapacitorDatabase").path ?? ""
        let vaultFilesPath = docsDir?.appendingPathComponent("mortakiz_vault").path ?? ""

        var freeBytes: Int64 = 0
        var totalBytes: Int64 = 0
        if let docsUrl = docsDir,
           let values = try? docsUrl.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey, .volumeTotalCapacityKey]) {
            freeBytes = values.volumeAvailableCapacityForImportantUsage ?? 0
            totalBytes = Int64(values.volumeTotalCapacity ?? 0)
        }

        call.resolve([
            "platform": "ios",
            "databaseDirectory": dbPath,
            "vaultFilesDirectory": vaultFilesPath,
            "documentsDirectory": docsDir?.path ?? "",
            "independentFromSafari": true,
            "freeStorageBytes": freeBytes,
            "totalStorageBytes": totalBytes
        ])
    }

    @objc func shareFileFromSandbox(_ call: CAPPluginCall) {
        guard let relativePath = call.getString("relativePath"), !relativePath.isEmpty else {
            call.reject("Missing relativePath")
            return
        }

        let fm = FileManager.default
        let dirParam = call.getString("directory") ?? "data"
        let baseDir: URL?
        switch dirParam {
        case "library":
            baseDir = fm.urls(for: .libraryDirectory, in: .userDomainMask).first
        case "applicationSupport":
            baseDir = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        default:
            baseDir = fm.urls(for: .documentDirectory, in: .userDomainMask).first
        }

        guard let rootUrl = baseDir?.standardizedFileURL else {
            call.reject("تعذر الوصول إلى مسار التخزين الداخلي للتطبيق")
            return
        }

        let fileUrl = rootUrl.appendingPathComponent(relativePath).standardizedFileURL
        let rootPrefix = rootUrl.path.hasSuffix("/") ? rootUrl.path : rootUrl.path + "/"
        guard fileUrl.path.hasPrefix(rootPrefix), fm.fileExists(atPath: fileUrl.path) else {
            call.reject("الملف غير موجود داخل مساحة التطبيق الخاصة")
            return
        }

        DispatchQueue.main.async {
            guard let rootVC = self.bridge?.viewController else {
                call.reject("No active view controller")
                return
            }
            let activityVC = UIActivityViewController(activityItems: [fileUrl], applicationActivities: nil)
            if let popover = activityVC.popoverPresentationController {
                popover.sourceView = rootVC.view
                popover.sourceRect = CGRect(x: rootVC.view.bounds.midX, y: rootVC.view.bounds.midY, width: 1, height: 1)
            }
            rootVC.present(activityVC, animated: true) {
                call.resolve(["ok": true])
            }
        }
    }

    @objc func shareText(_ call: CAPPluginCall) {
        guard let text = call.getString("text"), !text.isEmpty else {
            call.reject("Missing text")
            return
        }
        let title = call.getString("title") ?? "نظام مرتكز"
        DispatchQueue.main.async {
            guard let rootVC = self.bridge?.viewController else {
                call.reject("No active view controller")
                return
            }
            let activityVC = UIActivityViewController(activityItems: [text], applicationActivities: nil)
            activityVC.setValue(title, forKey: "subject")
            if let popover = activityVC.popoverPresentationController {
                popover.sourceView = rootVC.view
                popover.sourceRect = CGRect(x: rootVC.view.bounds.midX, y: rootVC.view.bounds.midY, width: 1, height: 1)
            }
            rootVC.present(activityVC, animated: true) {
                call.resolve(["ok": true])
            }
        }
    }

    @objc func triggerHaptic(_ call: CAPPluginCall) {
        let style = call.getString("style") ?? "light"
        DispatchQueue.main.async {
            switch style {
            case "success":
                let gen = UINotificationFeedbackGenerator()
                gen.prepare()
                gen.notificationOccurred(.success)
            case "warning":
                let gen = UINotificationFeedbackGenerator()
                gen.prepare()
                gen.notificationOccurred(.warning)
            case "error":
                let gen = UINotificationFeedbackGenerator()
                gen.prepare()
                gen.notificationOccurred(.error)
            case "medium":
                let gen = UIImpactFeedbackGenerator(style: .medium)
                gen.prepare()
                gen.impactOccurred()
            default:
                let gen = UIImpactFeedbackGenerator(style: .light)
                gen.prepare()
                gen.impactOccurred()
            }
            call.resolve(["ok": true])
        }
    }

    @objc func openExternalUrl(_ call: CAPPluginCall) {
        guard let urlStr = call.getString("url"),
              let url = URL(string: urlStr),
              let scheme = url.scheme?.lowercased(),
              scheme == "https" || scheme == "http" || scheme == "tel" || scheme == "mailto" else {
            call.reject("رابط غير صالح")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:]) { opened in
                call.resolve(["ok": opened])
            }
        }
    }
}
