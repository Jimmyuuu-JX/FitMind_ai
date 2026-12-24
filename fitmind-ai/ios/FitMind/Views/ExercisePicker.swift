import SwiftUI

enum PickerPurpose: Identifiable, Hashable {
    case add
    case replace(String)

    var id: Self { self }
}

struct ExercisePicker: View {
    let purpose: PickerPurpose
    let present: Set<String>
    @Environment(WorkoutLibrary.self) private var library
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var part: BodyPart?
    @State private var chosen: [String] = []

    var body: some View {
        NavigationStack {
            content
                .background(Palette.bg)
                .navigationTitle(purpose == .add ? "加动作" : "换动作")
                .navigationBarTitleDisplayMode(.inline)
                .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "搜动作")
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } } }
                .safeAreaInset(edge: .bottom) {
                    if !chosen.isEmpty {
                        FilledButton(title: "加入 \(chosen.count) 个动作") {
                            session.add(chosen)
                            dismiss()
                        }
                        .padding(.horizontal, 20).padding(.vertical, 8)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                }
                .animation(.snappy, value: chosen.isEmpty)
        }
        .presentationDragIndicator(.visible)
        .sensoryFeedback(.selection, trigger: chosen)
    }

    @ViewBuilder private var content: some View {
        switch library.state {
        case .loading:
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        case .failed:
            RetryView(title: "没取到动作库", detail: "检查一下网络再试。") { await library.load() }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .loaded:
            List {
                Section { chips }.listRowInsets(EdgeInsets()).listRowBackground(Color.clear)
                if query.isEmpty && part == nil && !recent.isEmpty {
                    Section("最近练过") { rows(recent) }
                }
                Section(query.isEmpty && part == nil ? "全部动作" : "\(matches.count) 个动作") {
                    if matches.isEmpty {
                        Text("没找到「\(query)」，换个说法试试").font(.fmBody).foregroundStyle(Palette.ink3)
                    }
                    rows(matches)
                }
            }
            .listSectionSpacing(12)
            .contentMargins(.top, 4, for: .scrollContent)
            .scrollContentBackground(.hidden)
            .scrollDismissesKeyboard(.immediately)
        }
    }

    private var chips: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                chip("全部", isOn: part == nil) { part = nil }
                ForEach(BodyPart.allCases, id: \.self) { item in
                    chip(item.rawValue, isOn: part == item) { part = part == item ? nil : item }
                }
            }
        }
        .scrollIndicators(.hidden)
        .scrollClipDisabled()
    }

    private func chip(_ title: String, isOn: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title).font(.fmBody.weight(isOn ? .semibold : .regular))
                .foregroundStyle(isOn ? Palette.onPrimary : Palette.ink2)
                .padding(.horizontal, 16).frame(minHeight: 44)
                .background(isOn ? Palette.primary : Palette.sunk, in: .capsule)
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    private func rows(_ exercises: [Exercise]) -> some View {
        ForEach(exercises) { exercise in
            let isPresent = present.contains(exercise.id)
            let isChosen = chosen.contains(exercise.id)
            Button { choose(exercise.id) } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(exercise.nameZh).font(.fmRow).foregroundStyle(isPresent ? Palette.ink3 : Palette.ink)
                        Text([exercise.bodyPart.rawValue, exercise.equipmentLabel].compactMap(\.self).joined(separator: " · "))
                            .font(.fmCaption).foregroundStyle(Palette.ink3)
                    }
                    Spacer()
                    if isPresent {
                        Text("已在训练里").font(.fmCaption).foregroundStyle(Palette.ink3)
                    } else if purpose == .add {
                        Image(systemName: isChosen ? "checkmark.circle.fill" : "plus.circle")
                            .font(.system(size: 22))
                            .foregroundStyle(isChosen ? Palette.primary : Palette.ink4)
                            .contentTransition(.symbolEffect(.replace))
                    }
                }
                .frame(minHeight: 44).contentShape(.rect)
            }
            .buttonStyle(.plain)
            .disabled(isPresent)
            .accessibilityAddTraits(isChosen ? .isSelected : [])
        }
        .listRowBackground(Palette.card)
    }

    private func choose(_ id: String) {
        switch purpose {
        case .add:
            if let index = chosen.firstIndex(of: id) { chosen.remove(at: index) } else { chosen.append(id) }
        case .replace(let old):
            session.replace(old, with: id)
            dismiss()
        }
    }

    private var recent: [Exercise] { library.recentExerciseIDs.prefix(8).compactMap { library.exercises[$0] } }

    private var matches: [Exercise] {
        library.exercises.values
            .filter { (part == nil || $0.bodyPart == part) && (query.isEmpty || $0.matches(query)) }
            .sorted { $0.nameZh.localizedCompare($1.nameZh) == .orderedAscending }
    }
}
