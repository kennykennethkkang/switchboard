// Shows one Switchboard notice and quits. A click starts it again with no notice to show:
// it brings the editor up and hands the notice's id to a running window.
import AppKit
import UserNotifications

struct Notice: Decodable {
  let id: String
  let title: String
  let what: String
  let text: String
  let sound: String
  let app: String?
}
struct Window: Decodable {
  let port: Int
  let pid: Int32
  let hubToken: String
}

// notifier.ts reads these.
let failed: Int32 = 1, refused: Int32 = 3

func windows() -> [Window] {
  let dir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".claude/switchboard")
  let files = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
  let changed = { (f: URL) in (try? f.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast }
  return files.filter { $0.lastPathComponent.range(of: "-[0-9]+\\.json$", options: .regularExpression) != nil }
    .sorted { changed($0) > changed($1) }
    .compactMap { try? JSONDecoder().decode(Window.self, from: Data(contentsOf: $0)) }
    .filter { kill($0.pid, 0) == 0 }
}

func tell(_ id: String, _ left: ArraySlice<Window>) {
  guard let w = left.first, let url = URL(string: "http://127.0.0.1:\(w.port)/hub") else { exit(left.isEmpty ? 0 : failed) }
  var req = URLRequest(url: url, timeoutInterval: 2)
  req.httpMethod = "POST"
  req.setValue("application/json", forHTTPHeaderField: "Content-Type")
  req.httpBody = try? JSONSerialization.data(withJSONObject: ["token": w.hubToken, "kind": "notice-click", "id": id])
  URLSession.shared.dataTask(with: req) { _, res, _ in
    if (res as? HTTPURLResponse)?.statusCode == 204 { exit(0) }
    tell(id, left.dropFirst())
  }.resume()
}

final class Clicks: NSObject, UNUserNotificationCenterDelegate {
  func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
    done()
    let id = r.notification.request.identifier
    guard r.actionIdentifier == UNNotificationDefaultActionIdentifier else { exit(0) }
    let next = { tell(id, windows()[...]) }
    guard let app = r.notification.request.content.userInfo["app"] as? String else { return next() }
    // The editor first: a window can only come to the front of the app in use.
    NSWorkspace.shared.openApplication(at: URL(fileURLWithPath: app), configuration: NSWorkspace.OpenConfiguration()) { _, _ in next() }
  }
}

func show(_ n: Notice) {
  let c = UNMutableNotificationContent()
  c.title = n.title
  c.subtitle = n.what
  c.body = n.text
  if !n.sound.isEmpty { c.sound = UNNotificationSound(named: UNNotificationSoundName(n.sound)) }
  if let app = n.app { c.userInfo = ["app": app] }
  center.add(UNNotificationRequest(identifier: n.id, content: c, trigger: nil)) { exit($0 == nil ? 0 : failed) }
}

/// macOS keeps a helper that quits while it asks as a no, so this one stays until the answer, and only one asks.
func ask(_ n: Notice) {
  let lock = open(NSTemporaryDirectory() + "switchboard-notifier.lock", O_CREAT | O_RDWR | O_CLOEXEC, 0o600)
  guard lock >= 0, flock(lock, LOCK_EX | LOCK_NB) == 0 else { exit(failed) }
  let asked = Date()
  center.requestAuthorization(options: [.alert, .sound]) { ok, _ in
    guard ok else { return center.getNotificationSettings { exit($0.authorizationStatus == .denied ? refused : failed) } }
    // Answered late: notifier.ts has shown this one the old way by now.
    if Date().timeIntervalSince(asked) > 14 { exit(failed) }
    show(n)
  }
}

let center = UNUserNotificationCenter.current(), clicks = Clicks()
center.delegate = clicks

if let raw = ProcessInfo.processInfo.environment["SWITCHBOARD_NOTICE"] {
  guard let n = try? JSONDecoder().decode(Notice.self, from: Data(raw.utf8)) else { exit(failed) }
  center.getNotificationSettings { s in
    switch s.authorizationStatus {
    case .notDetermined: ask(n)
    case .denied: exit(refused)
    default: show(n)
    }
  }
} else {
  // Opened by hand, with no click to follow.
  DispatchQueue.main.asyncAfter(deadline: .now() + 20) { exit(0) }
}

NSApplication.shared.setActivationPolicy(.accessory)
NSApplication.shared.run()
