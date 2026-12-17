// For menu_lang_test.py. Opens a WKWebView in an off-screen window, selects a word, right-clicks it and prints the items of the menu WebKit
// is about to show (willOpenMenu), then quits without showing it. Run inside an app bundle to test its Info.plist.
import Cocoa
import WebKit
class WV: WKWebView {
  override func willOpenMenu(_ menu: NSMenu, with event: NSEvent) {
    let t = menu.items.map { $0.title }.filter { !$0.isEmpty }
    print("preferred: \(Bundle.main.preferredLocalizations)")
    print("MENU: " + t.joined(separator: " | "))
    fflush(stdout); exit(0)
  }
}
class D: NSObject, NSApplicationDelegate, WKNavigationDelegate {
  var w: NSWindow!; var v: WV!
  func applicationDidFinishLaunching(_ n: Notification) {
    w = NSWindow(contentRect: NSRect(x: -4000, y: -4000, width: 400, height: 200), styleMask: [.borderless], backing: .buffered, defer: false)
    v = WV(frame: NSRect(x: 0, y: 0, width: 400, height: 200)); v.navigationDelegate = self
    w.contentView = v; w.orderBack(nil)
    v.loadHTMLString("<p id=p style='font:40px sans-serif;margin:0'>hello world</p>", baseURL: nil)
    DispatchQueue.main.asyncAfter(deadline: .now() + 15) { print("TIMEOUT"); exit(2) }
  }
  func webView(_ wv: WKWebView, didFinish nav: WKNavigation!) {
    wv.evaluateJavaScript("var r=document.createRange();r.selectNodeContents(document.getElementById('p').firstChild);var s=getSelection();s.removeAllRanges();s.addRange(r);1") { _, _ in
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
        let p = NSPoint(x: 40, y: 200 - 25)   // window coordinates (bottom-left origin): on the text
        for t in [NSEvent.EventType.rightMouseDown, .rightMouseUp] {
          let e = NSEvent.mouseEvent(with: t, location: p, modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: self.w.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1)!
          if t == .rightMouseDown { self.v.rightMouseDown(with: e) } else { self.v.rightMouseUp(with: e) }
        }
      }
    }
  }
}
let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
let d = D(); app.delegate = d; app.run()
