import SwiftUI

/// 动作库：左边选部位，右边看图；点开有动图和要点。
struct ExerciseLibraryView: View {
    @Environment(WorkoutLibrary.self) private var library
    @State private var part: BodyPart?
    @State private var query = ""

    var body: some View {
        content
            .background(Palette.bg)
            .navigationTitle("动作库").navigationBarTitleDisplayMode(.inline)
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "搜动作")
            .toolbar(.hidden, for: .tabBar)
            .sensoryFeedback(.selection, trigger: part)
    }

    @ViewBuilder private var content: some View {
        switch library.state {
        case .loading:
            ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
        case .failed:
            RetryView(title: "没取到动作库", detail: "检查一下网络再试。") { await library.load() }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .loaded:
            HStack(spacing: 0) {
                // 搜的时候是在整个库里找，部位先让开。
                if query.isEmpty { parts }
                grid
            }
            .frame(maxWidth: .infinity)
        }
    }

    private var parts: some View {
        ScrollView {
            VStack(spacing: 4) {
                partButton("常练", nil)
                ForEach(shownParts, id: \.self) { partButton($0.rawValue, $0) }
            }
            .padding(.leading, 12).padding(.vertical, 12)
        }
        .scrollIndicators(.hidden)
        .frame(width: 84)
    }

    private func partButton(_ title: String, _ value: BodyPart?) -> some View {
        let isOn = part == value
        return Button { part = value } label: {
            Text(title).font(.fmRow.weight(isOn ? .bold : .regular))
                .foregroundStyle(isOn ? Palette.onPrimary : Palette.ink2)
                .frame(maxWidth: .infinity, minHeight: 48)
                .background(isOn ? Palette.primary : .clear, in: .rect(cornerRadius: 14))
        }
        .buttonStyle(PressStyle())
        .accessibilityAddTraits(isOn ? .isSelected : [])
    }

    private var grid: some View {
        ScrollView {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 12), GridItem(.flexible())], spacing: 16) {
                ForEach(groups, id: \.title) { group in
                    Section {
                        ForEach(group.exercises, content: card)
                    } header: {
                        Text(group.title).font(.fmHeading).foregroundStyle(Palette.ink)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
            .padding(12)
            if groups.isEmpty {
                Text(query.isEmpty ? "练过几次之后，常练的动作会排在这里" : "没找到「\(query)」，换个说法试试")
                    .font(.fmBody).foregroundStyle(Palette.ink3).multilineTextAlignment(.center).padding(24)
                    .frame(maxWidth: .infinity)
            }
        }
        .frame(maxWidth: .infinity)
        .id(part)
        .scrollDismissesKeyboard(.immediately)
    }

    private func card(_ exercise: Exercise) -> some View {
        NavigationLink { ExerciseDetailView(exercise: exercise) } label: {
            VStack(alignment: .leading, spacing: 6) {
                GeometryReader { ExerciseFigure(exercise: exercise, size: $0.size.width) }.aspectRatio(1, contentMode: .fit)
                Text(exercise.nameZh).font(.fmBody.weight(.semibold)).foregroundStyle(Palette.ink)
                    .lineLimit(2, reservesSpace: true).multilineTextAlignment(.leading)
            }
        }
        .buttonStyle(PressStyle())
    }

    private struct Group { var title: String; var exercises: [Exercise] }

    private var shownParts: [BodyPart] {
        let known = Set(library.exercises.values.map(\.bodyPart))
        return BodyPart.allCases.filter(known.contains)
    }

    private var groups: [Group] {
        let all = library.exercises.values.sorted { $0.nameZh.localizedCompare($1.nameZh) == .orderedAscending }
        if !query.isEmpty {
            let found = all.filter { $0.matches(query) }
            return found.isEmpty ? [] : [Group(title: "\(found.count) 个动作", exercises: found)]
        }
        guard let part else {
            let usual = library.usualExerciseIDs.prefix(12).compactMap { library.exercises[$0] }
            return usual.isEmpty ? [] : [Group(title: "常练的", exercises: usual)]
        }
        let byEquipment = Dictionary(grouping: all.filter { $0.bodyPart == part }) { $0.equipmentLabel ?? "其他" }
        let order = ["杠铃", "哑铃", "绳索", "器械", "自重"]
        return byEquipment
            .sorted { (order.firstIndex(of: $0.key) ?? order.count, $0.key) < (order.firstIndex(of: $1.key) ?? order.count, $1.key) }
            .map { Group(title: $0.key, exercises: $0.value) }
    }
}
