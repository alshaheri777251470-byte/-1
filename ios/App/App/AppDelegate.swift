import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?
    private var privacyShieldView: UIVisualEffectView?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        showPrivacyShield()
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        showPrivacyShield()
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        hidePrivacyShield()
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        hidePrivacyShield()
    }

    func applicationWillTerminate(_ application: UIApplication) {
    }

    private func showPrivacyShield() {
        guard let window = self.window else { return }
        if privacyShieldView != nil { return }
        let blur = UIBlurEffect(style: .systemUltraThinMaterialDark)
        let effectView = UIVisualEffectView(effect: blur)
        effectView.frame = window.bounds
        effectView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        effectView.tag = 99401

        let badge = UILabel()
        badge.text = "نظام مرتكز — الخزنة محمية"
        badge.textColor = .white
        badge.font = UIFont.boldSystemFont(ofSize: 16)
        badge.textAlignment = .center
        badge.translatesAutoresizingMaskIntoConstraints = false
        effectView.contentView.addSubview(badge)
        NSLayoutConstraint.activate([
            badge.centerXAnchor.constraint(equalTo: effectView.contentView.centerXAnchor),
            badge.centerYAnchor.constraint(equalTo: effectView.contentView.centerYAnchor)
        ])

        window.addSubview(effectView)
        privacyShieldView = effectView
    }

    private func hidePrivacyShield() {
        guard let shield = privacyShieldView else { return }
        UIView.animate(withDuration: 0.15, animations: {
            shield.alpha = 0
        }) { _ in
            shield.removeFromSuperview()
            self.privacyShieldView = nil
        }
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}
