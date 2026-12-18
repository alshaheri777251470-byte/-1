import UIKit
import Capacitor

class MortakizViewController: CAPBridgeViewController {
    private var backgroundObserver: NSObjectProtocol?
    private var foregroundObserver: NSObjectProtocol?

    override open func viewDidLoad() {
        super.viewDidLoad()
        UIView.appearance().semanticContentAttribute = .forceRightToLeft
        view.backgroundColor = UIColor(red: 15.0 / 255.0, green: 37.0 / 255.0, blue: 55.0 / 255.0, alpha: 1.0)
        if let webView = webView {
            webView.isOpaque = false
            webView.backgroundColor = UIColor(red: 15.0 / 255.0, green: 37.0 / 255.0, blue: 55.0 / 255.0, alpha: 1.0)
            webView.scrollView.bounces = true
            webView.scrollView.contentInsetAdjustmentBehavior = .automatic
            webView.scrollView.keyboardDismissMode = .interactive
            webView.allowsBackForwardNavigationGestures = false
        }

        backgroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.willResignActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.bridge?.triggerWindowJSEvent(eventName: "mortakiz:ios-lifecycle", data: "{\"state\":\"background\"}")
        }

        foregroundObserver = NotificationCenter.default.addObserver(
            forName: UIApplication.didBecomeActiveNotification,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.bridge?.triggerWindowJSEvent(eventName: "mortakiz:ios-lifecycle", data: "{\"state\":\"foreground\"}")
        }
    }

    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(MortakizNativeVaultPlugin())
    }

    deinit {
        if let bg = backgroundObserver {
            NotificationCenter.default.removeObserver(bg)
        }
        if let fg = foregroundObserver {
            NotificationCenter.default.removeObserver(fg)
        }
    }
}
