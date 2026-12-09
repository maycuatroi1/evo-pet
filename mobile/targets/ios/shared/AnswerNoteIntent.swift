import ActivityKit
import AppIntents
import Foundation

// LiveActivityIntent runs perform() in the app's process, so it reads the app's keychain and its activities.
@available(iOS 17.0, *)
struct AnswerNoteIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Answer a note"
  static var isDiscoverable = false

  @Parameter(title: "Note")
  var key: String

  @Parameter(title: "Option")
  var option: String

  init() {}

  init(key: String, option: String) {
    self.key = key
    self.option = option
  }

  func perform() async throws -> some IntentResult {
    let answer = EvoPetShared.PendingAnswer(key: key, option: option, answeredAt: ISO8601DateFormatter().string(from: Date()))
    switch await AnswerSender.send(answer) {
    case .sent, .queued:
      await AnswerSender.settle(key: key, state: "answered")
    case .refused:
      await AnswerSender.settle(key: key, state: "closed")
    }
    return .result()
  }
}

enum AnswerSender {
  enum Outcome { case sent, queued, refused }

  private static let retryable: Set<Int> = [408, 425, 429]
  private static let keyCharacters = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))

  static func send(_ answer: EvoPetShared.PendingAnswer) async -> Outcome {
    guard let relay = EvoPetShared.loadRelay(),
          let key = answer.key.addingPercentEncoding(withAllowedCharacters: keyCharacters),
          let url = URL(string: "\(relay.url)/v1/notes/\(key)/answer")
    else {
      EvoPetShared.queue(answer)
      return .queued
    }
    var request = URLRequest(url: url, timeoutInterval: 15)
    request.httpMethod = "POST"
    request.setValue("Bearer \(relay.token)", forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Content-Type")
    request.httpBody = try? JSONSerialization.data(withJSONObject: ["key": answer.key, "option": answer.option, "answered_at": answer.answeredAt])
    do {
      let (_, response) = try await URLSession.shared.data(for: request)
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      if (200..<300).contains(status) { return .sent }
      if status >= 500 || retryable.contains(status) {
        EvoPetShared.queue(answer)
        return .queued
      }
      return .refused
    } catch {
      EvoPetShared.queue(answer)
      return .queued
    }
  }

  @available(iOS 16.2, *)
  static func settle(key: String, state: String) async {
    for activity in Activity<NoteActivityAttributes>.activities where activity.attributes.key == key {
      var content = activity.content.state
      content.state = state
      await activity.end(ActivityContent(state: content, staleDate: nil), dismissalPolicy: .after(Date().addingTimeInterval(5)))
    }
  }
}
