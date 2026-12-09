import ActivityKit
import Foundation

// The relay names this type in "attributes-type" of push-to-start; the app and widget targets compile this same file.
public struct NoteActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    public var title: String
    public var kind: String
    public var state: String
    public var urgent: Bool
    public var done: Int
    public var total: Int
    public var current: String?
    public var failed: Bool

    public init(title: String, kind: String, state: String, urgent: Bool, done: Int, total: Int, current: String?, failed: Bool) {
      self.title = title
      self.kind = kind
      self.state = state
      self.urgent = urgent
      self.done = done
      self.total = total
      self.current = current
      self.failed = failed
    }
  }

  public struct Option: Codable, Hashable {
    public var id: String
    public var label: String

    public init(id: String, label: String) {
      self.id = id
      self.label = label
    }
  }

  public var key: String
  public var source: String?
  public var options: [Option]

  public init(key: String, source: String?, options: [Option] = []) {
    self.key = key
    self.source = source
    self.options = options
  }

  private enum CodingKeys: String, CodingKey {
    case key, source, options
  }

  // Push-to-start attributes from the relay carry no options, so a missing key must decode.
  public init(from decoder: Decoder) throws {
    let c = try decoder.container(keyedBy: CodingKeys.self)
    key = try c.decode(String.self, forKey: .key)
    source = try c.decodeIfPresent(String.self, forKey: .source)
    options = try c.decodeIfPresent([Option].self, forKey: .options) ?? []
  }
}
