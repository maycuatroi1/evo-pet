import ActivityKit
import ExpoModulesCore

struct ContentStateRecord: Record {
  @Field var title: String = ""
  @Field var kind: String = "step"
  @Field var state: String = "open"
  @Field var urgent: Bool = false
  @Field var done: Int = 0
  @Field var total: Int = 0
  @Field var current: String?
  @Field var failed: Bool = false

  var contentState: NoteActivityAttributes.ContentState {
    .init(title: title, kind: kind, state: state, urgent: urgent, done: done, total: total, current: current, failed: failed)
  }
}

private extension Data {
  var hex: String { map { String(format: "%02x", $0) }.joined() }
}

public class EvoPetLiveActivityModule: Module {
  private var tasks: [Task<Void, Never>] = []
  private var watched = Set<String>()

  public func definition() -> ModuleDefinition {
    Name("EvoPetLiveActivity")

    Events("onPushToStartToken", "onActivityToken", "onActivityEnd")

    Function("isSupported") { () -> Bool in
      guard #available(iOS 16.2, *) else { return false }
      return ActivityAuthorizationInfo().areActivitiesEnabled
    }

    Function("activeKeys") { () -> [String] in
      guard #available(iOS 16.2, *) else { return [] }
      return Activity<NoteActivityAttributes>.activities.map { $0.attributes.key }
    }

    AsyncFunction("start") { (key: String, source: String?, state: ContentStateRecord) throws in
      guard #available(iOS 16.2, *) else { return }
      if Activity<NoteActivityAttributes>.activities.contains(where: { $0.attributes.key == key }) { return }
      let activity = try Activity.request(
        attributes: NoteActivityAttributes(key: key, source: source),
        content: ActivityContent(state: state.contentState, staleDate: nil),
        pushType: .token
      )
      self.watch(activity)
    }

    AsyncFunction("end") { (key: String) async in
      guard #available(iOS 16.2, *) else { return }
      for activity in Activity<NoteActivityAttributes>.activities where activity.attributes.key == key {
        await activity.end(nil, dismissalPolicy: .immediate)
      }
    }

    OnStartObserving {
      self.observe()
    }

    OnStopObserving {
      self.tasks.forEach { $0.cancel() }
      self.tasks = []
      self.watched = []
    }
  }

  private func observe() {
    guard #available(iOS 16.2, *) else { return }
    if #available(iOS 17.2, *) {
      tasks.append(Task { [weak self] in
        for await data in Activity<NoteActivityAttributes>.pushToStartTokenUpdates {
          self?.sendEvent("onPushToStartToken", ["token": data.hex])
        }
      })
    }
    Activity<NoteActivityAttributes>.activities.forEach { watch($0) }
    tasks.append(Task { [weak self] in
      for await activity in Activity<NoteActivityAttributes>.activityUpdates {
        self?.watch(activity)
      }
    })
  }

  @available(iOS 16.2, *)
  private func watch(_ activity: Activity<NoteActivityAttributes>) {
    guard watched.insert(activity.id).inserted else { return }
    let key = activity.attributes.key
    tasks.append(Task { [weak self] in
      for await data in activity.pushTokenUpdates {
        self?.sendEvent("onActivityToken", ["key": key, "token": data.hex])
      }
    })
    tasks.append(Task { [weak self] in
      for await state in activity.activityStateUpdates where state == .ended || state == .dismissed {
        self?.sendEvent("onActivityEnd", ["key": key])
      }
    })
  }
}
