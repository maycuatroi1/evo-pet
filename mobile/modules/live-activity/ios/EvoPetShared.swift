import Foundation
import Security

enum EvoPetShared {
  struct Snapshot: Codable {
    var open: Int
    var urgent: Int
    var topKey: String?
    var topTitle: String?
    var topKind: String?
    var topUrgent: Bool
    var updatedAt: Date

    static let empty = Snapshot(open: 0, urgent: 0, topKey: nil, topTitle: nil, topKind: nil, topUrgent: false, updatedAt: .distantPast)
  }

  struct Relay: Codable {
    var url: String
    var token: String
  }

  struct PendingAnswer: Codable {
    var key: String
    var option: String
    var answeredAt: String
  }

  static let widgetKind = "EvoPetNotes"
  private static let snapshotKey = "evo-pet.widget.snapshot"
  private static let answersKey = "evo-pet.widget.answers"
  private static let relayService = "evo-pet.relay"

  static var defaults: UserDefaults? {
    guard let group = Bundle.main.object(forInfoDictionaryKey: "EvoPetAppGroup") as? String else { return nil }
    return UserDefaults(suiteName: group)
  }

  static func readSnapshot() -> Snapshot {
    guard let data = defaults?.data(forKey: snapshotKey), let snap = try? JSONDecoder().decode(Snapshot.self, from: data) else { return .empty }
    return snap
  }

  static func writeSnapshot(_ snapshot: Snapshot) {
    guard let data = try? JSONEncoder().encode(snapshot) else { return }
    defaults?.set(data, forKey: snapshotKey)
  }

  static func queue(_ answer: PendingAnswer) {
    var all = queued()
    all.removeAll { $0.key == answer.key }
    all.append(answer)
    if let data = try? JSONEncoder().encode(all) { defaults?.set(data, forKey: answersKey) }
  }

  static func takeQueued() -> [PendingAnswer] {
    let all = queued()
    defaults?.removeObject(forKey: answersKey)
    return all
  }

  private static func queued() -> [PendingAnswer] {
    guard let data = defaults?.data(forKey: answersKey) else { return [] }
    return (try? JSONDecoder().decode([PendingAnswer].self, from: data)) ?? []
  }

  private static var relayQuery: [String: Any] {
    [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: relayService, kSecAttrAccount as String: "device"]
  }

  // Lock Screen buttons run while the phone is locked, so the token must be readable after first unlock.
  static func saveRelay(_ relay: Relay?) {
    SecItemDelete(relayQuery as CFDictionary)
    guard let relay, let data = try? JSONEncoder().encode(relay) else { return }
    var item = relayQuery
    item[kSecValueData as String] = data
    item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    SecItemAdd(item as CFDictionary, nil)
  }

  static func loadRelay() -> Relay? {
    var query = relayQuery
    query[kSecReturnData as String] = true
    query[kSecMatchLimit as String] = kSecMatchLimitOne
    var out: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
    return try? JSONDecoder().decode(Relay.self, from: data)
  }
}
