import SwiftUI
import WidgetKit

@main
struct EvoPetWidgets: WidgetBundle {
  var body: some Widget {
    NotesWidget()
    NoteLiveActivity()
  }
}

enum Palette {
  static let paper = Color(red: 1.0, green: 0.992, blue: 0.969)
  static let ink = Color(red: 0.122, green: 0.141, blue: 0.188)
  static let muted = Color(red: 0.420, green: 0.447, blue: 0.502)
  static let accent = Color(red: 0.310, green: 0.486, blue: 1.0)
  static let urgent = Color(red: 0.898, green: 0.282, blue: 0.302)
  static let attention = Color(red: 0.961, green: 0.647, blue: 0.141)
  static let calm = Color(red: 0.188, green: 0.643, blue: 0.424)
  static let idle = Color(red: 0.604, green: 0.639, blue: 0.698)

  static func lamp(kind: String?, urgent: Bool) -> Color {
    if urgent { return Palette.urgent }
    switch kind {
    case "decide": return attention
    case "do", "visual": return accent
    case "step": return calm
    case .some: return idle
    case .none: return calm
    }
  }
}

struct PipGlyph: View {
  var lamp: Color
  var size: CGFloat = 28

  var body: some View {
    ZStack {
      RoundedRectangle(cornerRadius: size * 0.42, style: .continuous)
        .fill(Palette.paper)
        .overlay(RoundedRectangle(cornerRadius: size * 0.42, style: .continuous).stroke(Palette.ink.opacity(0.25), lineWidth: 1))
        .frame(width: size, height: size * 0.86)
        .offset(y: size * 0.07)
      HStack(spacing: size * 0.22) {
        Circle().fill(Palette.ink).frame(width: size * 0.12)
        Circle().fill(Palette.ink).frame(width: size * 0.12)
      }
      .offset(y: size * 0.08)
      Circle().fill(lamp).frame(width: size * 0.2).offset(y: -size * 0.46)
    }
    .frame(width: size, height: size * 1.1)
    .accessibilityHidden(true)
  }
}
