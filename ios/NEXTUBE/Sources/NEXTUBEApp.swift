import SwiftUI
import AVKit

@main
struct NEXTUBEApp: App {
  var body: some Scene {
    WindowGroup {
      ContentView()
    }
  }
}

struct ContentView: View {
  @State private var selectedSection: String = "Home"
  @State private var healthText: String = "Connecting to NEXTUBE API..."
  private let sections = ["Home", "Trending", "Shorts", "Creator Studio", "Premium", "Account"]

  var body: some View {
    NavigationSplitView {
      List(sections, id: \.self, selection: $selectedSection) { section in
        Text(section)
      }
      .navigationTitle("NEXTUBE")
    } detail: {
      VStack(alignment: .leading, spacing: 14) {
        Text(selectedSection).font(.largeTitle.bold())
        Text("Your Videos. Your World. • Developed by Puneet.")
          .foregroundStyle(.secondary)
        Text("Universal iPhone & iPad SwiftUI app wired to shared REST API. Sign in with Apple, AVPlayer adaptive playback, APNs & StoreKit 2 slots ready for Apple Developer credentials.")
          .font(.callout)
        Text(healthText)
          .font(.caption.monospaced())
          .padding(10)
          .background(Color.secondary.opacity(0.12))
          .cornerRadius(10)
        Spacer()
      }
      .padding()
      .task { await checkHealth() }
    }
    .tint(.red)
  }

  private func checkHealth() async {
    guard let url = URL(string: "http://127.0.0.1:8787/api/health") else { return }
    do {
      let (data, _) = try await URLSession.shared.data(from: url)
      healthText = String(data: data, encoding: .utf8) ?? "OK"
    } catch {
      healthText = "Offline / API unreachable: \(error.localizedDescription)"
    }
  }
}
