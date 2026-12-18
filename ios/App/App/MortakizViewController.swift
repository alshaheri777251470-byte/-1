import UIKit
import Capacitor

class MortakizViewController: CAPBridgeViewController {
    override open func viewDidLoad() {
        super.viewDidLoad()
        UIView.appearance().semanticContentAttribute = .forceRightToLeft
        webView?.scrollView.bounces = true
        webView?.allowsBackForwardNavigationGestures = false
    }

    override open func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(MortakizNativeVaultPlugin())
    }
}
