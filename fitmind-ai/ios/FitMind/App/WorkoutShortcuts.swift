import AppIntents

struct WorkoutShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: CompleteSetIntent(), phrases: ["\(.applicationName)做完一组", "用\(.applicationName)记一组"],
            shortTitle: "做完一组", systemImageName: "checkmark"
        )
    }
}
