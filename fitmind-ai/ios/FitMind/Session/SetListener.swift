import AVFoundation
import Observation
@preconcurrency import Speech

/// 听一句话，停下来就交结果。能在手机上识别时只在手机上识别，录音不外传。
@MainActor @Observable
final class SetListener {
    enum State: Equatable {
        case idle
        case listening(String)
        case failed(String, isPermission: Bool)
    }

    private(set) var state = State.idle
    /// 麦克风真的开了；在这之前说的话听不到。
    private(set) var isReady = false
    /// 现在声音多大，0 到 1，给声音条用。
    private(set) var level = 0.0
    private var recognition: Recognition?
    private var silence: Task<Void, Never>?
    private var pause = 1.2
    private var onSentence: (@MainActor @Sendable (String) -> Void)?

    var isListening: Bool { if case .listening = state { true } else { false } }

    /// - Parameter pause: 停多久算说完；问问题时想的时间长一些。
    func start(pause: Double = 1.2, _ onSentence: @escaping @MainActor @Sendable (String) -> Void) {
        guard !isListening else { return stop() }
        self.pause = pause
        self.onSentence = onSentence
        state = .listening("")
        Task { await listen(onSentence) }
    }

    private func listen(_ onSentence: @escaping @MainActor @Sendable (String) -> Void) async {
        guard await Self.isAllowed() else {
            fail("没开麦克风或语音识别，点这里去打开", isPermission: true)
            return
        }
        guard isListening else { return }
        do {
            recognition = try Recognition { [weak self] text, isFinal in
                Task { @MainActor in self?.hear(text, isFinal: isFinal, onSentence) }
            } onLevel: { [weak self] level in
                Task { @MainActor in if self?.isListening == true { self?.level = level } }
            }
            isReady = true
            endAfterSilence(seconds: 6, onSentence)
        } catch {
            stop()
            fail("现在用不了麦克风，点一下也能改", isPermission: false)
        }
    }

    func stop() {
        silence?.cancel()
        recognition?.stop()
        recognition = nil
        isReady = false
        level = 0
        state = .idle
    }

    /// 说明停几秒就收起来，把位置还给「刚才那组」。
    func fail(_ text: String, isPermission: Bool) {
        let failure = State.failed(text, isPermission: isPermission)
        state = failure
        Task {
            try? await Task.sleep(for: .seconds(5))
            if state == failure { state = .idle }
        }
    }

    private func hear(_ text: String?, isFinal: Bool, _ onSentence: @escaping @MainActor @Sendable (String) -> Void) {
        guard isListening else { return }
        if let text { state = .listening(text) }
        if isFinal || text == nil { finish(onSentence) } else { endAfterSilence(seconds: pause, onSentence) }
    }

    private func endAfterSilence(seconds: Double, _ onSentence: @escaping @MainActor @Sendable (String) -> Void) {
        silence?.cancel()
        silence = Task {
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { finish(onSentence) }
        }
    }

    /// 用户说自己说完了，不用等停顿。
    func finish() {
        if let onSentence { finish(onSentence) }
    }

    private func finish(_ onSentence: @MainActor (String) -> Void) {
        guard case .listening(let text) = state else { return }
        stop()
        onSentence(text)
    }

    /// 音量换成 0 到 1：安静的房间接近 0，正常说话在中间往上。
    nonisolated static func level(rms: Double) -> Double {
        min(1, max(0, (20 * log10(max(rms, 1e-6)) + 52) / 34))
    }

    private static func isAllowed() async -> Bool {
        let speech = await withCheckedContinuation { continuation in
            // 系统在后台线程回话，不能沾主线程隔离，否则一回话就崩。
            SFSpeechRecognizer.requestAuthorization { @Sendable status in
                continuation.resume(returning: status == .authorized)
            }
        }
        guard speech else { return false }
        return await AVAudioApplication.requestRecordPermission()
    }
}

/// 麦克风和识别器。回调来自系统的音频线程，所以不绑在主线程上。
private final class Recognition: @unchecked Sendable {
    private let engine = AVAudioEngine()
    private let request = SFSpeechAudioBufferRecognitionRequest()
    private var task: SFSpeechRecognitionTask?

    init(
        _ onUpdate: @escaping @Sendable (String?, Bool) -> Void, onLevel: @escaping @Sendable (Double) -> Void
    ) throws {
        guard let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "zh-CN")), recognizer.isAvailable else {
            throw CocoaError(.featureUnsupported)
        }
        request.shouldReportPartialResults = true
        request.requiresOnDeviceRecognition = recognizer.supportsOnDeviceRecognition
        request.contextualStrings = ["公斤", "个", "次", "做完了", "轻松", "吃力"]

        let audio = AVAudioSession.sharedInstance()
        // 不打断正在放的音乐。
        try audio.setCategory(.playAndRecord, mode: .measurement, options: [.duckOthers, .allowBluetoothHFP, .defaultToSpeaker])
        // 默认录音时不震动，开始听的那一下就感觉不到。
        try audio.setAllowHapticsAndSystemSoundsDuringRecording(true)
        try audio.setActive(true, options: .notifyOthersOnDeactivation)
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw CocoaError(.featureUnsupported) }
        let request = request
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { @Sendable buffer, _ in
            request.append(buffer)
            guard let samples = buffer.floatChannelData?[0], buffer.frameLength > 0 else { return }
            let count = Int(buffer.frameLength)
            let sum = (0..<count).reduce(0.0) { $0 + Double(samples[$1] * samples[$1]) }
            onLevel(SetListener.level(rms: (sum / Double(count)).squareRoot()))
        }
        engine.prepare()
        try engine.start()
        task = recognizer.recognitionTask(with: request) { @Sendable result, error in
            if let result {
                onUpdate(result.bestTranscription.formattedString, result.isFinal)
            } else if error != nil {
                onUpdate(nil, true)
            }
        }
    }

    func stop() {
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request.endAudio()
        task?.cancel()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
