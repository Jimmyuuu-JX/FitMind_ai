import Testing
@testable import FitMind

struct VoiceLevelTests {
    @Test func quietRoomStaysLowAndSpeechIsVisible() {
        #expect(SetListener.level(rms: 0) == 0)
        #expect(SetListener.level(rms: 0.002) < 0.1)
        #expect(SetListener.level(rms: 0.02) > 0.45)
        #expect(SetListener.level(rms: 1) == 1)
    }
}
