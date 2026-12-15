import Foundation
import SwiftUI
import UIKit
import KotlinModules

final class AppDelegate: NSObject, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data,
    ) {
        let token = deviceToken.map { String(format: "%02.2hhx", $0) }.joined()
        AppGraphHolder.shared.updatePushToken(token: token)
    }

    func application(
        _ application: UIApplication,
        didFailToRegisterForRemoteNotificationsWithError error: Error,
    ) {
        NSLog("APNs registration failed: %@", error.localizedDescription)
    }
}

struct ComposeHost: UIViewControllerRepresentable {
    let factory: () -> UIViewController

    func makeUIViewController(context: Context) -> UIViewController {
        factory()
    }

    func updateUIViewController(_ uiViewController: UIViewController, context: Context) {}
}

struct ContentView: View {
    @State private var signedIn: Bool = false

    var body: some View {
        Group {
            if signedIn {
                TabView {
                    ComposeHost(factory: { ViewControllerKt.FleetViewController() })
                        .ignoresSafeArea()
                        .tabItem {
                            Label("Fleet", systemImage: "antenna.radiowaves.left.and.right")
                        }
                    ComposeHost(factory: { ViewControllerKt.AlertsViewController() })
                        .ignoresSafeArea()
                        .tabItem {
                            Label("Alerts", systemImage: "bell")
                        }
                    ComposeHost(factory: { ViewControllerKt.SettingsViewController() })
                        .ignoresSafeArea()
                        .tabItem {
                            Label("Settings", systemImage: "gearshape")
                        }
                }
            } else {
                ComposeHost(factory: { ViewControllerKt.LoginViewController() })
                    .ignoresSafeArea()
            }
        }
        .onAppear {
            ViewControllerKt.watchSessionSignedIn { value in
                signedIn = value.boolValue
            }
        }
    }
}

@main
struct iosApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    init() {
        if let url = Bundle.main.object(forInfoDictionaryKey: "BackendURL") as? String {
            AppGraphHolder.shared.configureBackendUrl(url: url)
        }
        AppGraphHolder.installNotifications()
    }

    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
