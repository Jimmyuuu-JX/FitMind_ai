import Charts
import SwiftUI

/// 身体数据：体重走势、每天的记录。一天一条。
struct BodyDataView: View {
    static let unitKey = "body-weight-unit"

    @Environment(ProfileStore.self) private var store
    @AppStorage(Self.unitKey) private var unit = WeightUnit.kg
    @State private var hasFailed = false
    @State private var editing: Entry?
    @State private var removing: BodyMeasurement?
    @State private var isConfirmingAll = false
    @State private var isDeleting = false
    @State private var deleteFailed = false

    /// 打开表单：记新的一天，或改某一天。
    private struct Entry: Identifiable {
        let id = UUID()
        var measurement: BodyMeasurement?
    }

    var body: some View {
        Group {
            if let items = store.body?.items {
                if items.isEmpty {
                    EmptyPage(title: "还没有身体数据", detail: "先记一次，之后这里会画出变化。", button: "记一次") { editing = Entry() }
                        .frame(maxHeight: .infinity)
                } else {
                    list(items)
                }
            } else if hasFailed {
                RetryView(title: "没取到身体数据", detail: "记下的都还在，再试一次就好。") { await load() }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(Palette.bg)
        .navigationTitle("身体数据").navigationBarTitleDisplayMode(.inline)
        .toolbar {
            Menu("更多", systemImage: "ellipsis") {
                Picker("体重单位", selection: $unit) {
                    ForEach(WeightUnit.allCases, id: \.self) { Text($0.label).tag($0) }
                }
                if store.body?.items.isEmpty == false {
                    Button("删除全部身体数据", systemImage: "trash", role: .destructive) { isConfirmingAll = true }
                }
            }
            .disabled(isDeleting)
            .confirmationDialog("删除全部身体数据？训练记录不受影响，删除后找不回来", isPresented: $isConfirmingAll, titleVisibility: .visible) {
                Button("删除全部身体数据", role: .destructive) { delete { try await store.deleteAllBody() } }
                Button("取消", role: .cancel) {}
            }
        }
        .sheet(item: $editing) { BodyEntryView(measurement: $0.measurement, unit: unit) }
        .alert("没删掉，数据还在", isPresented: $deleteFailed) { Button("好") {} } message: { Text("检查一下网络，稍后再试。") }
        .task { await load() }
    }

    private func list(_ items: [BodyMeasurement]) -> some View {
        List {
            Section { trend(items) }.listRowBackground(Palette.card)
            Section("记录") {
                ForEach(items) { item in
                    Button { editing = Entry(measurement: item) } label: { row(item) }
                        .swipeActions {
                            Button("删除") { removing = item }.tint(Palette.danger)
                        }
                        .confirmationDialog(
                            "删除\(item.date.dayLabel())的身体数据？", isPresented: isRemoving(item), titleVisibility: .visible
                        ) {
                            Button("删除这一天的数据", role: .destructive) { delete { try await store.delete(item) } }
                            Button("取消", role: .cancel) {}
                        }
                }
            }
            .listRowBackground(Palette.card)
        }
        .scrollContentBackground(.hidden)
        .refreshable { await load() }
        .safeAreaInset(edge: .bottom) {
            FilledButton(title: "记一次", icon: "plus") { editing = Entry() }
                .padding(.horizontal, 20).padding(.vertical, 8)
        }
    }

    private func isRemoving(_ item: BodyMeasurement) -> Binding<Bool> {
        Binding { removing?.id == item.id } set: { if !$0 { removing = nil } }
    }

    private func row(_ item: BodyMeasurement) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(item.date.dayLabel()).font(.fmRow).foregroundStyle(Palette.ink)
                Text(detail(item)).font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3).lineLimit(1)
            }
            Spacer()
            if let weight = item.values[.weightKg] {
                Text(unit.text(weight)).font(.fmRow.weight(.semibold)).monospacedDigit().foregroundStyle(Palette.ink)
            }
        }
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }

    /// 体重之外填了什么。
    private func detail(_ item: BodyMeasurement) -> String {
        let parts = BodyField.allCases.compactMap { field -> String? in
            guard field != .weightKg, let value = item.values[field] else { return nil }
            return "\(field.label) \(field.isWeight ? unit.text(value) : value.kg + (field == .bodyFatPercent ? "%" : " cm"))"
        }
        return parts.isEmpty ? "只记了体重" : parts.joined(separator: " · ")
    }

    // MARK: - 走势

    @ViewBuilder private func trend(_ items: [BodyMeasurement]) -> some View {
        let points = items.compactMap { item in item.values[.weightKg].map { (item.date, $0 * unit.perKilogram) } }
            .prefix(60).reversed().map { WeightPoint(date: $0.0, value: $0.1) }
        let target = items.first { $0.values[.targetWeightKg] != nil }?.values[.targetWeightKg]
        VStack(alignment: .leading, spacing: 12) {
            if let last = points.last {
                VStack(alignment: .leading, spacing: 2) {
                    Text(headline(points)).font(.fmConclusion).foregroundStyle(Palette.ink)
                    if let target {
                        let left = last.value / unit.perKilogram - target
                        Text(abs(left) < 0.05 ? "到目标体重了" : "离目标 \(unit.text(target)) 还差 \(unit.text(abs(left)))")
                            .font(.fmCaption).monospacedDigit().foregroundStyle(Palette.ink3)
                    }
                }
                if points.count > 1 { chart(points) }
            } else {
                Text("记下体重后，这里会画出变化").font(.fmBody).foregroundStyle(Palette.ink3)
            }
        }
        .padding(.vertical, 8)
    }

    private func headline(_ points: [WeightPoint]) -> String {
        guard let first = points.first, let last = points.last else { return "" }
        let now = unit.text(last.value / unit.perKilogram)
        guard points.count > 1 else { return "体重 \(now)" }
        let change = last.value - first.value
        let days = first.date.days(to: last.date)
        if abs(change) < 0.05 { return "体重 \(now)，\(days) 天没变" }
        return "体重 \(now)，\(days) 天\(change > 0 ? "涨" : "降")了 \(unit.text(abs(change) / unit.perKilogram))"
    }

    private func chart(_ points: [WeightPoint]) -> some View {
        let values = points.map(\.value)
        let low = values.min() ?? 0, high = values.max() ?? 0
        let pad = max((high - low) * 0.25, 1)
        return Chart(points) { point in
            LineMark(x: .value("日期", point.date), y: .value("体重", point.value))
                .foregroundStyle(Palette.primary).lineStyle(.init(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
            if point == points.last {
                PointMark(x: .value("日期", point.date), y: .value("体重", point.value))
                    .foregroundStyle(Palette.primary).symbolSize(90)
            }
        }
        .chartYScale(domain: (low - pad)...(high + pad))
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 3)) {
                AxisGridLine().foregroundStyle(Palette.line)
                AxisValueLabel().foregroundStyle(Palette.ink3)
            }
        }
        .chartXAxis {
            AxisMarks(values: [points[0].date, points[points.count - 1].date]) { value in
                AxisValueLabel(anchor: value.index == 0 ? .topLeading : .topTrailing) {
                    if let date = value.as(Date.self) { Text(date.axisLabel).foregroundStyle(Palette.ink3) }
                }
            }
        }
        .frame(height: 160)
        .accessibilityLabel(headline(points))
    }

    // MARK: - 读和删

    private func load() async {
        hasFailed = false
        do { try await store.loadBody() } catch is CancellationError {} catch { hasFailed = true }
    }

    private func delete(_ work: @escaping () async throws -> Void) {
        isDeleting = true
        Task {
            do { try await work() } catch { deleteFailed = true }
            isDeleting = false
        }
    }
}

private struct WeightPoint: Identifiable, Equatable {
    var date: Date
    var value: Double
    var id: Date { date }
}

/// 记一天的身体数据。常填的放前面，围度收起来。
private struct BodyEntryView: View {
    let unit: WeightUnit
    let isNew: Bool
    @State private var day: Date
    /// 按显示的单位填的数。
    @State private var values: [BodyField: Double]
    @State private var before: [BodyField: Double]
    @State private var showsGirths: Bool
    @State private var accepts = false
    @State private var isSaving = false
    @State private var message: String?
    @Environment(ProfileStore.self) private var store
    @Environment(SessionStore.self) private var session
    @Environment(\.dismiss) private var dismiss

    init(measurement: BodyMeasurement?, unit: WeightUnit) {
        self.unit = unit
        isNew = measurement == nil
        _day = State(initialValue: measurement?.date ?? .now)
        let shown = Self.shown(measurement?.values ?? [:], unit)
        _values = State(initialValue: shown)
        _before = State(initialValue: shown)
        _showsGirths = State(initialValue: BodyField.girths.contains { shown[$0] != nil })
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    if isNew {
                        DatePicker("日期", selection: $day, in: ...Date.now, displayedComponents: .date)
                            .environment(\.locale, Locale(identifier: "zh_CN"))
                    }
                    ForEach(BodyField.main, id: \.self, content: row)
                }
                .listRowBackground(Palette.card)
                Section {
                    DisclosureGroup("围度", isExpanded: $showsGirths) { ForEach(BodyField.girths, id: \.self, content: row) }
                }
                .listRowBackground(Palette.card)
                if needsConsent {
                    Section {
                        HealthConsentRow(
                            text: "我同意 FitMind 处理我主动填写的健康数据，仅用于本功能的记录、展示与同步。这项同意与注册分开，可随时删除对应数据；全部健康数据删除后，同意会一并撤回。",
                            isAccepted: $accepts
                        )
                    }
                    .listRowBackground(Palette.card)
                }
            }
            .font(.fmRow).foregroundStyle(Palette.ink)
            .scrollContentBackground(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .background(Palette.bg)
            .disabled(isSaving)
            .navigationTitle(isNew ? "记身体数据" : day.dayLabel()).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("取消") { dismiss() }.disabled(isSaving) }
                ToolbarItem(placement: .confirmationAction) {
                    Button { Task { await save() } } label: {
                        if isSaving { ProgressView() } else { Text("保存").fontWeight(.semibold) }
                    }
                    .disabled(isSaving || values == before)
                }
            }
            .numberEntry()
            .formMessage(message)
        }
        .interactiveDismissDisabled(isSaving || values != before)
        .onAppear { fill(day) }
        .onChange(of: day) { fill(day) }
        .onChange(of: values) { message = nil }
        .onChange(of: accepts) { if accepts { message = nil } }
    }

    private func row(_ field: BodyField) -> some View {
        HStack {
            Text(field.label)
            Spacer()
            NumberField(label: field.label, value: $values[field], decimals: 1)
            Text(field.isWeight ? unit.label : field == .bodyFatPercent ? "%" : "cm")
                .font(.fmCaption).foregroundStyle(Palette.ink3).frame(width: 32, alignment: .leading)
        }
        .frame(minHeight: 32)
    }

    /// 一天只有一条，保存会整条换掉：那天已经记过的先填上，目标体重照上次的。手上刚填的不动。
    private func fill(_ day: Date) {
        guard isNew else { return }
        let typed = values.filter { before[$0.key] != $0.value }
        let items = store.body?.items ?? []
        var known = items.first { $0.measuredOn == day.dayKey }?.values ?? [:]
        if known[.targetWeightKg] == nil {
            known[.targetWeightKg] = items.first { $0.values[.targetWeightKg] != nil }?.values[.targetWeightKg]
        }
        before = Self.shown(known, unit)
        values = before.merging(typed) { $1 }
        if BodyField.girths.contains(where: { values[$0] != nil }) { showsGirths = true }
    }

    private var needsConsent: Bool { store.body?.healthConsentOnFile != true }

    private func save() async {
        let stored = values.map { ($0.key, $0.key.isWeight ? $0.value / unit.perKilogram : $0.value) }
        if stored.isEmpty {
            message = "至少填一项。要删掉这一天，回上一页左滑"
            return
        }
        if let wrong = stored.first(where: { !$0.0.range.contains($0.1) }) {
            message = "\(wrong.0.label)好像不对，看一下"
            return
        }
        if needsConsent && !accepts {
            message = "第一次保存前，先勾选同意"
            return
        }
        isSaving = true
        defer { isSaving = false }
        let consents = needsConsent
        do {
            try await store.saveBody(Dictionary(uniqueKeysWithValues: stored), on: day, consents: consents)
            session.notice = .init(text: "身体数据已保存")
            dismiss()
        } catch let error as APIError where error.isHealthConsentRejected {
            accepts = false
            message = consents ? "隐私政策更新了，先更新 app，或到网页版填写" : "存身体数据前要你同意，勾选后再保存"
        } catch {
            message = "没存上，再试一次。填的都还在"
        }
    }

    private static func shown(_ values: [BodyField: Double], _ unit: WeightUnit) -> [BodyField: Double] {
        Dictionary(uniqueKeysWithValues: values.map { ($0.key, $0.key.isWeight ? $0.value * unit.perKilogram : $0.value) })
    }
}
