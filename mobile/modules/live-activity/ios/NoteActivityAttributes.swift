import ActivityKit
import Foundation

// The relay names this type in "attributes-type" of push-to-start; the widget extension compiles this same file.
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

  public var key: String
  public var source: String?

  public init(key: String, source: String?) {
    self.key = key
    self.source = source
  }
}
