import CryptoKit
import Foundation

enum APIError: Error, Equatable {
    /// 请求没有得到完整回复：断网、超时、连接中断。服务端可能已经处理了。
    case network(offline: Bool)
    case unauthorized
    case consentRequired
    case notFound
    case rateLimited
    case server(status: Int, code: String?)
    case unreadable
}

/// FitMind 服务端的 HTTP 客户端。会话走服务端下发的 HttpOnly cookie，由系统的
/// cookie 存储保管，app 自己不读也不存 token。
final class APIClient: Sendable {
    let baseURL: URL
    private let session: URLSession
    private let cache: ResponseCache

    init(baseURL: URL, session: URLSession? = nil, cache: ResponseCache = .init()) {
        self.baseURL = baseURL
        self.cache = cache
        if let session {
            self.session = session
        } else {
            let configuration = URLSessionConfiguration.default
            configuration.timeoutIntervalForRequest = 15
            configuration.urlCache = nil
            self.session = URLSession(configuration: configuration)
        }
    }

    static let serverURL: URL = {
        let value = Bundle.main.object(forInfoDictionaryKey: "FMAPIBaseURL") as? String
        guard let value, let url = URL(string: value) else {
            preconditionFailure("Info.plist 缺少 FMAPIBaseURL")
        }
        return url
    }()

    static func live() -> APIClient { APIClient(baseURL: serverURL) }

    /// - Parameter cached: 断网时返回上一次成功的结果，让没信号的健身房也能开始训练。
    func get<Value: Decodable>(_ path: String, query: [String: String] = [:], cached: Bool = false) async throws -> Value {
        let request = makeRequest("GET", path, query: query)
        do {
            let data = try await send(request)
            let value: Value = try decode(data)
            if cached { cache.store(data, for: request.url) }
            return value
        } catch let error as APIError {
            if cached, case .network = error, let data = cache.data(for: request.url) {
                return try decode(data)
            }
            throw error
        }
    }

    func post<Value: Decodable>(_ path: String, body: some Encodable) async throws -> Value {
        try decode(try await send(makeRequest("POST", path, body: body)))
    }

    func patch(_ path: String, body: some Encodable) async throws {
        _ = try await send(makeRequest("PATCH", path, body: body))
    }

    /// 用 PUT 的都是个人资料接口，请求里的字段名是驼峰，不转成下划线。
    func put<Value: Decodable>(_ path: String, body: some Encodable) async throws -> Value {
        try decode(try await send(makeRequest("PUT", path, body: body, encoder: JSONEncoder())))
    }

    func delete(_ path: String) async throws {
        _ = try await send(makeRequest("DELETE", path))
    }

    func delete(_ path: String, body: some Encodable) async throws {
        _ = try await send(makeRequest("DELETE", path, body: body))
    }

    /// 服务端推送的事件流（SSE），每条事件的 `data` 是一段 JSON。
    func events<Event: Decodable & Sendable>(
        _ path: String, body: some Encodable & Sendable
    ) -> AsyncThrowingStream<Event, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    var request = try makeRequest("POST", path, body: body)
                    request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                    // 教练想的时候可能一分多钟没有新内容。
                    request.timeoutInterval = 120
                    let (bytes, response) = try await session.bytes(for: request)
                    if (response as? HTTPURLResponse)?.statusCode != 200 {
                        var data = Data()
                        for try await byte in bytes { data.append(byte) }
                        try check(response, data)
                        throw APIError.unreadable
                    }
                    for try await line in bytes.lines where line.hasPrefix("data: ") {
                        guard let event = try? Self.decoder.decode(Event.self, from: Data(line.dropFirst(6).utf8))
                        else { throw APIError.unreadable }
                        continuation.yield(event)
                    }
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: Self.transportError(error))
                }
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    var hasSessionCookie: Bool {
        session.configuration.httpCookieStorage?.cookies(for: baseURL)?.isEmpty == false
    }

    func forgetSession() {
        let storage = session.configuration.httpCookieStorage
        storage?.cookies(for: baseURL)?.forEach { storage?.deleteCookie($0) }
        cache.clear()
    }

    // MARK: - 传输

    private struct Envelope<Value: Decodable>: Decodable {
        var data: Value
    }

    private struct ErrorEnvelope: Decodable {
        struct Body: Decodable { var code: String }
        var error: Body
    }

    private func makeRequest(_ method: String, _ path: String, query: [String: String] = [:]) -> URLRequest {
        var url = baseURL.appending(path: path)
        if !query.isEmpty {
            url.append(queryItems: query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) })
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return request
    }

    private func makeRequest(
        _ method: String, _ path: String, body: some Encodable, encoder: JSONEncoder = APIClient.encoder
    ) throws -> URLRequest {
        var request = makeRequest(method, path)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try encoder.encode(body)
        return request
    }

    private func send(_ request: URLRequest) async throws -> Data {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch {
            throw Self.transportError(error)
        }
        try check(response, data)
        return data
    }

    private static func transportError(_ error: Error) -> Error {
        guard let error = error as? URLError else { return error }
        if error.code == .cancelled { return CancellationError() }
        return APIError.network(offline: error.code == .notConnectedToInternet)
    }

    private func check(_ response: URLResponse, _ data: Data) throws {
        guard let http = response as? HTTPURLResponse else { throw APIError.unreadable }
        if (200..<300).contains(http.statusCode) { return }

        let code = (try? Self.decoder.decode(ErrorEnvelope.self, from: data))?.error.code
        switch (http.statusCode, code) {
        case (401, _): throw APIError.unauthorized
        case (403, "CONSENT_REQUIRED"): throw APIError.consentRequired
        case (404, _): throw APIError.notFound
        case (429, _): throw APIError.rateLimited
        default: throw APIError.server(status: http.statusCode, code: code)
        }
    }

    private func decode<Value: Decodable>(_ data: Data) throws -> Value {
        do {
            return try Self.decoder.decode(Envelope<Value>.self, from: data).data
        } catch {
            throw APIError.unreadable
        }
    }

    // MARK: - JSON

    static let encoder: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.keyEncodingStrategy = .convertToSnakeCase
        encoder.dateEncodingStrategy = .custom { date, encoder in
            var container = encoder.singleValueContainer()
            try container.encode(date.formatted(iso8601))
        }
        return encoder
    }()

    static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        decoder.dateDecodingStrategy = .custom { decoder in
            let text = try decoder.singleValueContainer().decode(String.self)
            if let date = try? Date(text, strategy: iso8601) { return date }
            return try Date(text, strategy: .iso8601)
        }
        return decoder
    }()

    static let iso8601 = Date.ISO8601FormatStyle(includingFractionalSeconds: true)
}

/// 上一次成功的 GET 回复，断网时顶上。退出登录时清空。
struct ResponseCache: Sendable {
    var directory = URL.cachesDirectory.appending(path: "responses")

    func store(_ data: Data, for url: URL?) {
        guard let file = file(for: url) else { return }
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try? data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func data(for url: URL?) -> Data? {
        file(for: url).flatMap { try? Data(contentsOf: $0) }
    }

    func clear() {
        try? FileManager.default.removeItem(at: directory)
    }

    private func file(for url: URL?) -> URL? {
        guard let url else { return nil }
        let name = SHA256.hash(data: Data(url.absoluteString.utf8)).map { String(format: "%02x", $0) }.joined()
        return directory.appending(path: name)
    }
}
