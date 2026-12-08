import SwiftUI
import WidgetKit

struct NotesEntry: TimelineEntry {
  let date: Date
  let snapshot: EvoPetShared.Snapshot
}

struct NotesProvider: TimelineProvider {
  func placeholder(in context: Context) -> NotesEntry {
    NotesEntry(date: Date(), snapshot: .init(open: 2, urgent: 1, topKey: nil, topTitle: "Deploy to production?", topKind: "decide", topUrgent: true, updatedAt: Date()))
  }

  func getSnapshot(in context: Context, completion: @escaping (NotesEntry) -> Void) {
    completion(context.isPreview ? placeholder(in: context) : NotesEntry(date: Date(), snapshot: EvoPetShared.readSnapshot()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<NotesEntry>) -> Void) {
    completion(Timeline(entries: [NotesEntry(date: Date(), snapshot: EvoPetShared.readSnapshot())], policy: .never))
  }
}

struct NotesWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: EvoPetShared.widgetKind, provider: NotesProvider()) { entry in
      NotesWidgetView(snapshot: entry.snapshot)
    }
    .configurationDisplayName("Notes")
    .description("Open and urgent notes from evo-pet.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}

private func summary(_ s: EvoPetShared.Snapshot) -> String {
  if s.open == 0 { return "All clear" }
  let notes = s.open == 1 ? "1 note" : "\(s.open) notes"
  return s.urgent > 0 ? "\(notes), \(s.urgent) urgent" : notes
}

struct NotesWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let snapshot: EvoPetShared.Snapshot

  var body: some View {
    content
      .widgetURL(URL(string: "evopet://"))
      .modifier(WidgetBackground())
  }

  @ViewBuilder private var content: some View {
    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        VStack(spacing: 0) {
          Text("\(snapshot.open)").font(.title2.weight(.bold)).widgetAccentable()
          if snapshot.urgent > 0 {
            Text("\(snapshot.urgent) urgent").font(.system(size: 9, weight: .semibold)).lineLimit(1)
          }
        }
      }
      .accessibilityLabel(summary(snapshot))
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        Text(summary(snapshot)).font(.headline).widgetAccentable().lineLimit(1)
        if let title = snapshot.topTitle, snapshot.open > 0 {
          Text(title).font(.caption).lineLimit(2)
        }
      }
    case .accessoryInline:
      Text("evo-pet: \(summary(snapshot))")
    default:
      HomeNotes(snapshot: snapshot, wide: family == .systemMedium)
    }
  }
}

struct HomeNotes: View {
  let snapshot: EvoPetShared.Snapshot
  let wide: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      HStack(alignment: .center, spacing: 8) {
        PipGlyph(lamp: snapshot.open == 0 ? Palette.calm : Palette.lamp(kind: snapshot.topKind, urgent: snapshot.urgent > 0), size: 30)
        VStack(alignment: .leading, spacing: 0) {
          Text("\(snapshot.open)").font(.title.weight(.bold)).foregroundStyle(Palette.ink)
          Text(snapshot.open == 1 ? "open note" : "open notes").font(.caption).foregroundStyle(Palette.muted)
        }
      }
      if snapshot.urgent > 0 {
        Text("\(snapshot.urgent) urgent").font(.caption.weight(.semibold)).foregroundStyle(Palette.urgent)
      }
      Spacer(minLength: 0)
      if let title = snapshot.topTitle, snapshot.open > 0 {
        Text(title).font(.footnote).foregroundStyle(Palette.ink).lineLimit(wide ? 2 : 3)
      } else {
        Text("Nothing needs you right now.").font(.footnote).foregroundStyle(Palette.muted)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

struct WidgetBackground: ViewModifier {
  func body(content: Content) -> some View {
    if #available(iOS 17.0, *) {
      content.containerBackground(for: .widget) { Palette.paper }
    } else {
      content.padding().background(Palette.paper)
    }
  }
}
