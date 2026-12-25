import Foundation
import Testing
@testable import FitMind

struct ProfileTests {
    private func json(_ value: some Encodable) throws -> [String: Any] {
        try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any])
    }

    @Test func injuryTextBecomesCleanTags() {
        #expect(AthleteProfile.injuryTags("膝盖, 肩、Elbow  膝盖，") == ["膝盖", "肩", "elbow"])
        #expect(AthleteProfile.injuryTags(" ， ") == [])
        #expect(AthleteProfile.injuryTags((1...12).map(String.init).joined(separator: ",")).count == 10)
    }

    /// 服务端不收多余的字段，也不认下划线写法。
    @Test func athleteRequestUsesTheServerFieldNames() throws {
        let profile = AthleteProfile(injuryConstraints: ["肩"])
        #expect(try Set(json(SaveAthleteRequest(profile, consent: nil)).keys) == ["goal", "weeklyDays", "availableEquipment", "injuryConstraints"])
        let consent = try json(SaveAthleteRequest(profile, consent: HealthConsent()))["sensitiveHealthConsent"] as? [String: Any]
        #expect(consent?["accepted"] as? Bool == true)
        #expect(consent?["policy_version"] as? String == HealthConsent.policyVersion)
    }

    /// 那天原来有、这次删掉的数要写成空，不能不写。
    @Test func bodyRequestSendsEmptyFieldsAsNull() throws {
        let sent = try json(SaveBodyRequest(measuredOn: "2026-12-25", values: [.weightKg: 72.4], consent: nil))
        #expect(sent["weightKg"] as? Double == 72.4)
        #expect(sent["waistCm"] is NSNull)
        #expect(sent.count == BodyField.allCases.count + 1)
    }

    @Test func bodyReplyReadsOnlyWhatWasFilledIn() throws {
        let text = #"{"items":[{"id":"1","measuredOn":"2026-12-25","weightKg":72.4,"waistCm":null,"leftUpperArmCm":33}],"healthConsentOnFile":true}"#
        let state = try APIClient.decoder.decode(BodyState.self, from: Data(text.utf8))
        #expect(state.items.first?.values == [.weightKg: 72.4, .leftUpperArmCm: 33])
    }

    @Test func aMissingDigitIsNotAWeight() {
        #expect(!BodyField.weightKg.range.contains(7))
        #expect(BodyField.weightKg.range.contains(72.4))
    }

    @Test func weightReadsInEitherUnit() {
        #expect(WeightUnit.kg.text(72.4) == "72.4 公斤")
        #expect(WeightUnit.jin.text(72.4) == "144.8 斤")
    }
}
