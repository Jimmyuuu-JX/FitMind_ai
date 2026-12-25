import SwiftUI

/// 改已经存下的训练：时间、每组的数字、增删组和动作。
struct WorkoutEditView: View {
    @State private var edit: WorkoutEdit
    @State private var before: WorkoutEdit
    @State private var isSaving = false
    @State private var hasFailed = false
    @State private var message: String?
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var isPicking = false
    @State private var isConfirmingDiscard = false
    let onSaved: (WorkoutDetail?) -> Void
    @Environment(WorkoutLibrary.self) private var library
    @Environment(\.dismiss) private var dismiss

    init(_ edit: WorkoutEdit, onSaved: @escaping (WorkoutDetail?) -> Void) {
        _edit = State(initialValue: edit)
        _before = State(initialValue: edit)
        self.onSaved = onSaved
    }

    var body: some View {
        NavigationStack {
            List {
                time
                ForEach($edit.groups) { group in section(group) }
                Section {
                    Button { isPicking = true } label: {
                        Label("加动作", systemImage: "plus").font(.fmHeading).foregroundStyle(Palette.primary)
                            .frame(maxWidth: .infinity, minHeight: 44)
                    }
                }
                .listRowBackground(Palette.card)
                Section("备注") {
                    TextField("没有备注", text: $edit.note, axis: .vertical).font(.fmRow).lineLimit(1...6)
                }
                .listRowBackground(Palette.card)
            }
            .listSectionSpacing(12)
            .scrollContentBackground(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .background(Palette.bg)
            .disabled(isSaving)
            .formMessage(message)
            .animation(.snappy, value: edit.groups.flatMap(\.sets).map(\.id))
            .navigationTitle("修改训练").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { if isChanged { isConfirmingDiscard = true } else { dismiss() } }
                        .disabled(isSaving)
                        .confirmationDialog("改过的还没保存", isPresented: $isConfirmingDiscard, titleVisibility: .visible) {
                            Button("不保存", role: .destructive) { leave() }
                            Button("接着改", role: .cancel) {}
                        }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button { Task { await save() } } label: {
                        if isSaving { ProgressView() } else { Text("保存").fontWeight(.semibold) }
                    }
                    .disabled(isSaving || !isChanged)
                }
            }
            .numberEntry()
        }
        .interactiveDismissDisabled(isChanged || isSaving)
        .onChange(of: edit) { message = nil }
        .sheet(isPresented: $isPicking) {
            ExercisePicker(purpose: .add, present: Set(edit.groups.map(\.id))) { ids in
                edit.add(ids.compactMap { library.exercises[$0] })
            }
        }
    }

    private var isChanged: Bool { edit != before || hasFailed }

    private var time: some View {
        Section {
            DatePicker("开始", selection: $edit.startedAt, in: ...max(.now, before.startedAt))
                .environment(\.locale, Locale(identifier: "zh_CN"))
            HStack {
                Text("时长")
                Spacer()
                NumberField(label: "时长，分钟", value: whole($edit.minutes))
                    .modifier(NumberBox(width: 72))
                Text("分钟").foregroundStyle(Palette.ink3)
            }
        }
        .font(.fmRow).foregroundStyle(Palette.ink)
        .listRowBackground(Palette.card)
    }

    private func section(_ group: Binding<WorkoutEdit.Group>) -> some View {
        Section {
            ForEach(group.sets) { set in row(set, in: group.wrappedValue) }
                .onDelete { group.wrappedValue.sets.remove(atOffsets: $0) }
            Button("加一组") { edit.addSet(to: group.wrappedValue.id) }
                .font(.fmBody.weight(.semibold)).foregroundStyle(Palette.primary)
                .frame(maxWidth: .infinity, minHeight: 32)
        } header: {
            Text(group.wrappedValue.name).font(.fmHeading).foregroundStyle(Palette.ink).textCase(nil)
        }
        .listRowBackground(Palette.card)
    }

    private func row(_ set: Binding<WorkoutEdit.EditSet>, in group: WorkoutEdit.Group) -> some View {
        let index = group.sets.firstIndex { $0.id == set.wrappedValue.id } ?? 0
        let name = set.wrappedValue.isWarmup ? "热身" : "第 \(group.sets[...index].count { !$0.isWarmup }) 组"
        // 特大字号一行放不下：组名一行，数字一行。
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4)) : AnyLayout(HStackLayout(spacing: 8))
        return layout {
            Menu {
                Button(set.wrappedValue.isWarmup ? "改成正式组" : "改成热身组", systemImage: "flame") {
                    set.wrappedValue.isWarmup.toggle()
                }
                Button("删除这一组", systemImage: "trash", role: .destructive) {
                    if let at = edit.groups.firstIndex(where: { $0.id == group.id }) {
                        edit.groups[at].sets.removeAll { $0.id == set.wrappedValue.id }
                    }
                }
            } label: {
                Text(name).font(.fmBody).foregroundStyle(Palette.ink2)
                    .frame(minWidth: 64, minHeight: 44, alignment: .leading).contentShape(.rect)
            }
            .accessibilityHint("改成热身组或删除")
            HStack(spacing: 8) {
                Spacer(minLength: 0)
                NumberField(label: "\(group.name)\(name)重量", value: set.weightKg, decimals: 2)
                    .modifier(NumberBox(width: 72))
                Text("kg").fixedSize().font(.fmCaption).foregroundStyle(Palette.ink3)
                NumberField(label: "\(group.name)\(name)次数", value: whole(set.reps))
                    .modifier(NumberBox(width: 56))
                Text("次").fixedSize().font(.fmCaption).foregroundStyle(Palette.ink3)
            }
        }
    }

    private func whole(_ value: Binding<Int?>) -> Binding<Double?> {
        Binding { value.wrappedValue.map(Double.init) } set: { value.wrappedValue = $0.map { Int($0) } }
    }

    private func save() async {
        if let problem = edit.problem {
            message = problem
            return
        }
        isSaving = true
        defer { isSaving = false }
        do {
            onSaved(try await library.save(edit, isRetry: hasFailed))
            dismiss()
        } catch {
            hasFailed = true
            message = if case .network? = error as? APIError { "网络不太稳，没存完。改的都还在，再点一次保存" }
                else { "没存完。改的都还在，再点一次保存" }
        }
    }

    /// 存到一半又不要了：已经存上的部分以服务端为准，回去要看到真实的样子。
    private func leave() {
        if hasFailed { Task { onSaved(try? await library.reload(edit.original.id)) } }
        dismiss()
    }
}

private struct NumberBox: ViewModifier {
    var width: CGFloat
    @ScaledMetric private var scale = 1.0

    func body(content: Content) -> some View {
        content.padding(.horizontal, 10).frame(minWidth: width, maxWidth: width * scale, minHeight: 40)
            .background(Palette.sunk, in: .rect(cornerRadius: 10))
    }
}
