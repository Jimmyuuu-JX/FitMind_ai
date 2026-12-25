import SwiftUI

enum PickerPurpose: Identifiable, Hashable {
    case add
    /// 只挑一个动作来看，不改训练。
    case view
    case replace(String)

    var id: Self { self }
}

struct ExercisePicker: View {
    let purpose: PickerPurpose
    let present: Set<String>
    let onPick: ([String]) -> Void
    @Environment(WorkoutLibrary.self) private var library
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""
    @State private var part: BodyPart?
    @State private var chosen: [String] = []
    @State private var shown: Exercise?

    init(purpose: PickerPurpose, present: Set<String>, part: BodyPart? = nil, onPick: @escaping ([String]) -> Void) {
        self.purpose = purpose
        self.present = present
        self.onPick = onPick
        _part = State(initialValue: part)
    }

    var body: some View {
        NavigationStack {
            content
                .background(Palette.bg)
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "搜动作")
                .toolbar { ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() } } }
                .safeAreaInset(edge: .bottom) {
                    if !chosen.isEmpty {
                        FilledButton(title: "加入 \(chosen.count) 个动作") {
                            onPick(chosen)
                            dismiss()
                        }
                        .padding(.horizontal, 20).padding(.vertical, 8)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                }
                .animation(.snappy, value: chosen.isEmpty)
        }
        .sheet(item: $shown) { ExerciseDetailSheet(exercise: $0) }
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
                Chip(title: "全部", isOn: part == nil) { part = nil }
                ForEach(BodyPart.allCases, id: \.self) { item in
                    Chip(title: item.rawValue, isOn: part == item) { part = part == item ? nil : item }
                }
            }
        }
        .scrollIndicators(.hidden)
        .scrollClipDisabled()
    }

    private var title: String {
        switch purpose {
        case .add: "加动作"
        case .view: "看哪个动作"
        case .replace: "换动作"
        }
    }

    private func rows(_ exercises: [Exercise]) -> some View {
        ForEach(exercises) { exercise in
            let isPresent = present.contains(exercise.id)
            let isChosen = chosen.contains(exercise.id)
            HStack(spacing: 12) {
                // 点图看怎么做，点其他地方就是选它。
                Button { shown = exercise } label: { ExerciseFigure(exercise: exercise, size: 60) }
                    .buttonStyle(.borderless).accessibilityLabel("看\(exercise.nameZh)怎么做")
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
                    .frame(minHeight: 60).contentShape(.rect)
                }
                .buttonStyle(.borderless)
                .disabled(isPresent)
                .accessibilityAddTraits(isChosen ? .isSelected : [])
            }
        }
        .listRowInsets(EdgeInsets(top: 6, leading: 12, bottom: 6, trailing: 16))
        .listRowBackground(Palette.card)
    }

    private func choose(_ id: String) {
        switch purpose {
        case .add:
            if let index = chosen.firstIndex(of: id) { chosen.remove(at: index) } else { chosen.append(id) }
        case .replace, .view:
            onPick([id])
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
