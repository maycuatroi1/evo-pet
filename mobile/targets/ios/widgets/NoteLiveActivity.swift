import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

private let appURL = URL(string: "evopet://")!

struct NoteLiveActivity: Widget {
  var body: some WidgetConfiguration {
    ActivityConfiguration(for: NoteActivityAttributes.self) { context in
      LockScreenNote(attributes: context.attributes, state: context.state)
        .padding(14)
        .activityBackgroundTint(Palette.paper)
        .activitySystemActionForegroundColor(Palette.ink)
        .widgetURL(appURL)
    } dynamicIsland: { context in
      DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          PipGlyph(lamp: lamp(context.state), size: 30)
        }
        DynamicIslandExpandedRegion(.trailing) {
          StatusBadge(state: context.state)
        }
        DynamicIslandExpandedRegion(.center) {
          Text(context.state.title).font(.headline).lineLimit(1)
        }
        DynamicIslandExpandedRegion(.bottom) {
          NoteDetail(attributes: context.attributes, state: context.state)
        }
      } compactLeading: {
        PipGlyph(lamp: lamp(context.state), size: 18)
      } compactTrailing: {
        CompactStatus(state: context.state)
      } minimal: {
        MinimalStatus(state: context.state)
      }
      .widgetURL(appURL)
      .keylineTint(lamp(context.state))
    }
  }
}

private func lamp(_ state: NoteActivityAttributes.ContentState) -> Color {
  Palette.lamp(kind: state.kind, urgent: state.urgent || state.failed)
}

private func progress(_ state: NoteActivityAttributes.ContentState) -> Double {
  state.total > 0 ? Double(state.done) / Double(state.total) : 0
}

private func settledText(_ state: NoteActivityAttributes.ContentState) -> String? {
  switch state.state {
  case "answered": return "Sent"
  case "closed": return "Closed"
  case "done": return "Done"
  case "snoozed": return "Snoozed"
  default: return nil
  }
}

struct LockScreenNote: View {
  let attributes: NoteActivityAttributes
  let state: NoteActivityAttributes.ContentState

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      HStack(alignment: .top, spacing: 10) {
        PipGlyph(lamp: lamp(state), size: 30)
        VStack(alignment: .leading, spacing: 2) {
          Text(state.title).font(.headline).foregroundStyle(Palette.ink).lineLimit(2)
          if let source = attributes.source {
            Text(source).font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
          }
        }
        Spacer(minLength: 0)
        StatusBadge(state: state)
      }
      NoteDetail(attributes: attributes, state: state)
    }
  }
}

struct NoteDetail: View {
  let attributes: NoteActivityAttributes
  let state: NoteActivityAttributes.ContentState

  var body: some View {
    if state.kind == "step" {
      StepProgress(state: state)
    } else if let settled = settledText(state) {
      Text(settled).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.muted)
    } else {
      DecideOptions(key: attributes.key, options: attributes.options)
    }
  }
}

struct StepProgress: View {
  let state: NoteActivityAttributes.ContentState

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      ProgressView(value: progress(state))
        .tint(state.failed ? Palette.urgent : Palette.calm)
        .accessibilityLabel("\(state.done) of \(state.total) steps done")
      HStack {
        Text(state.failed ? "A step failed" : state.current ?? (state.done == state.total ? "All steps done" : "Waiting"))
          .font(.subheadline)
          .foregroundStyle(state.failed ? Palette.urgent : Palette.ink)
          .lineLimit(1)
        Spacer(minLength: 8)
        Text("\(state.done)/\(state.total)").font(.subheadline.monospacedDigit()).foregroundStyle(Palette.muted)
      }
    }
  }
}

struct DecideOptions: View {
  let key: String
  let options: [NoteActivityAttributes.Option]

  var body: some View {
    HStack(spacing: 8) {
      ForEach(options, id: \.id) { option in
        OptionButton(key: key, option: option)
      }
    }
  }
}

struct OptionButton: View {
  let key: String
  let option: NoteActivityAttributes.Option

  var body: some View {
    if #available(iOS 17.0, *) {
      Button(intent: AnswerNoteIntent(key: key, option: option.id)) { label }
        .buttonStyle(.plain)
    } else {
      Link(destination: appURL) { label }
    }
  }

  private var label: some View {
    Text(option.label)
      .font(.subheadline.weight(.semibold))
      .lineLimit(1)
      .minimumScaleFactor(0.8)
      .frame(maxWidth: .infinity, minHeight: 36)
      .foregroundStyle(Palette.ink)
      .background(Palette.attention.opacity(0.25), in: RoundedRectangle(cornerRadius: 8, style: .continuous))
  }
}

struct StatusBadge: View {
  let state: NoteActivityAttributes.ContentState

  var body: some View {
    if state.kind == "step" {
      Text("\(state.done)/\(state.total)").font(.caption.monospacedDigit().weight(.semibold)).foregroundStyle(lamp(state))
    } else if state.urgent {
      Text("Urgent").font(.caption.weight(.semibold)).foregroundStyle(Palette.urgent)
    } else {
      Text("Decide").font(.caption.weight(.semibold)).foregroundStyle(Palette.muted)
    }
  }
}

struct CompactStatus: View {
  let state: NoteActivityAttributes.ContentState

  var body: some View {
    if state.kind == "step" {
      Text("\(state.done)/\(state.total)").font(.caption2.monospacedDigit()).foregroundStyle(lamp(state))
    } else {
      Image(systemName: settledText(state) == nil ? "questionmark.bubble.fill" : "checkmark.circle.fill").foregroundStyle(lamp(state))
    }
  }
}

struct MinimalStatus: View {
  let state: NoteActivityAttributes.ContentState

  var body: some View {
    if state.kind == "step" {
      ProgressView(value: progress(state)).progressViewStyle(.circular).tint(lamp(state))
    } else {
      PipGlyph(lamp: lamp(state), size: 16)
    }
  }
}
