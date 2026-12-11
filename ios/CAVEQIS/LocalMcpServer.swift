import Foundation
import Network
import Security

final class LocalMcpServer {
    private let queue = DispatchQueue(label: "xyz.caveqis.ios.mcp", qos: .userInitiated)
    private var listener: NWListener?
    private var pendingReplies: [Int: NWConnection] = [:]
    private var nextReqId = 1
    private static let maxPendingRequests = 4
    private(set) var port: UInt16 = 0
    private(set) var token: String = ""

    private static func constantTimeEqual(_ a: String, _ b: String) -> Bool {
        let aBytes = Array(a.utf8)
        let bBytes = Array(b.utf8)
        guard aBytes.count == bBytes.count else { return false }
        var diff: UInt8 = 0
        for i in 0..<aBytes.count {
            diff |= aBytes[i] ^ bBytes[i]
        }
        return diff == 0
    }

    var onRequest: ((Int, String) -> Void)?

    func start(completion: @escaping (Result<(String, String), Error>) -> Void) {
        if listener != nil, port != 0 {
            completion(.success(("http://127.0.0.1:\(port)/mcp", token)))
            return
        }
        var bytes = [UInt8](repeating: 0, count: 32)
        _ = SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes)
        let generated = Data(bytes).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
        self.token = generated

        do {
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: .any)
            let listener = try NWListener(using: params)
            self.listener = listener

            var completed = false
            listener.stateUpdateHandler = { [weak self] state in
                guard let self else { return }
                switch state {
                case .ready:
                    if let assigned = listener.port?.rawValue, !completed {
                        completed = true
                        self.port = assigned
                        let url = "http://127.0.0.1:\(assigned)/mcp"
                        let tok = self.token
                        DispatchQueue.main.async { completion(.success((url, tok))) }
                    }
                case .failed(let error):
                    if !completed {
                        completed = true
                        DispatchQueue.main.async { completion(.failure(error)) }
                    }
                default:
                    break
                }
            }
            listener.newConnectionHandler = { [weak self] connection in
                self?.handle(connection)
            }
            listener.start(queue: queue)
        } catch {
            completion(.failure(error))
        }
    }

    func stop() {
        queue.async { [weak self] in
            guard let self else { return }
            self.listener?.cancel()
            self.listener = nil
            self.port = 0
            for conn in self.pendingReplies.values { conn.cancel() }
            self.pendingReplies.removeAll()
        }
    }

    func sendReply(reqId: Int, status: Int, body: String) {
        queue.async { [weak self] in
            guard let self, let conn = self.pendingReplies.removeValue(forKey: reqId) else { return }
            let statusText: String
            switch status {
            case 200: statusText = "200 OK"
            case 202: statusText = "202 Accepted"
            case 504: statusText = "504 Gateway Timeout"
            default: statusText = "\(status) Error"
            }
            let data = Data(body.utf8)
            var header = "HTTP/1.1 \(statusText)\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Length: \(data.count)\r\nConnection: close\r\n"
            if !data.isEmpty { header += "Content-Type: application/json\r\n" }
            header += "\r\n"
            var response = Data(header.utf8)
            response.append(data)
            conn.send(content: response, completion: .contentProcessed { _ in conn.cancel() })
        }
    }

    private func handle(_ connection: NWConnection) {
        if pendingReplies.count >= Self.maxPendingRequests {
            connection.cancel()
            return
        }
        connection.start(queue: queue)
        let timeout = DispatchWorkItem { [weak connection] in
            connection?.cancel()
        }
        queue.asyncAfter(deadline: .now() + 15, execute: timeout)
        readRequest(on: connection, buffer: Data(), timeout: timeout)
    }

    private func readRequest(on connection: NWConnection, buffer: Data, timeout: DispatchWorkItem) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 32768) { [weak self] data, _, isComplete, error in
            guard let self else {
                timeout.cancel()
                return
            }
            var current = buffer
            if let data { current.append(data) }
            if current.count > 65536 || error != nil {
                timeout.cancel()
                connection.cancel()
                return
            }
            if let sep = current.range(of: Data("\r\n\r\n".utf8)) {
                let headerData = current.subdata(in: 0..<sep.lowerBound)
                let bodyStart = sep.upperBound
                guard let headerText = String(data: headerData, encoding: .utf8) else {
                    timeout.cancel()
                    self.replyRaw(status: "400 Bad Request", extra: "", on: connection)
                    return
                }
                let lines = headerText.components(separatedBy: "\r\n")
                let first = (lines.first ?? "").split(separator: " ")
                guard first.count >= 2 else {
                    timeout.cancel()
                    self.replyRaw(status: "400 Bad Request", extra: "", on: connection)
                    return
                }
                let method = String(first[0])
                let path = String(first[1])
                var headers: [String: String] = [:]
                var duplicateSensitive = false
                for line in lines.dropFirst() {
                    if let idx = line.firstIndex(of: ":") {
                        let key = line[..<idx].trimmingCharacters(in: .whitespaces).lowercased()
                        let val = line[line.index(after: idx)...].trimmingCharacters(in: .whitespaces)
                        if headers[key] != nil && ["host", "origin", "authorization", "content-length", "transfer-encoding", "content-type"].contains(key) {
                            duplicateSensitive = true
                        }
                        headers[key] = val
                    }
                }
                guard !duplicateSensitive, headers["transfer-encoding"] == nil else {
                    timeout.cancel()
                    self.replyRaw(status: "400 Bad Request", extra: "", on: connection)
                    return
                }
                guard path == "/mcp" else {
                    timeout.cancel()
                    self.replyRaw(status: "404 Not Found", extra: "", on: connection)
                    return
                }
                guard headers["host"] == "127.0.0.1:\(self.port)", headers["origin"] == nil else {
                    timeout.cancel()
                    self.replyRaw(status: "403 Forbidden", extra: "", on: connection)
                    return
                }
                guard let auth = headers["authorization"],
                      Self.constantTimeEqual(auth, "Bearer \(self.token)") else {
                    timeout.cancel()
                    self.replyRaw(status: "401 Unauthorized", extra: "WWW-Authenticate: Bearer\r\n", on: connection)
                    return
                }
                guard method == "POST" else {
                    timeout.cancel()
                    self.replyRaw(status: "405 Method Not Allowed", extra: "Allow: POST\r\n", on: connection)
                    return
                }
                let contentType = (headers["content-type"] ?? "").split(separator: ";").first?.trimmingCharacters(in: .whitespaces).lowercased() ?? ""
                guard contentType == "application/json" else {
                    timeout.cancel()
                    self.replyRaw(status: "415 Unsupported Media Type", extra: "", on: connection)
                    return
                }
                let rawLength = headers["content-length"] ?? ""
                guard !rawLength.isEmpty, rawLength.count <= 7, rawLength.allSatisfy({ $0.isASCII && $0.isNumber }),
                      let contentLength = Int(rawLength) else {
                    timeout.cancel()
                    self.replyRaw(status: "400 Bad Request", extra: "", on: connection)
                    return
                }
                guard contentLength <= 28672 else {
                    timeout.cancel()
                    self.replyRaw(status: "413 Payload Too Large", extra: "", on: connection)
                    return
                }
                let receivedBody = current.count - bodyStart
                if receivedBody >= contentLength {
                    timeout.cancel()
                    if self.pendingReplies.count >= Self.maxPendingRequests {
                        self.replyRaw(status: "503 Service Unavailable", extra: "", on: connection)
                        return
                    }
                    let bodyData = current.subdata(in: bodyStart..<(bodyStart + contentLength))
                    let bodyText = String(data: bodyData, encoding: .utf8) ?? ""
                    let reqId = self.nextReqId
                    self.nextReqId += 1
                    self.pendingReplies[reqId] = connection
                    DispatchQueue.main.async { [weak self] in
                        self?.onRequest?(reqId, bodyText)
                    }
                    return
                }
            }
            if isComplete {
                timeout.cancel()
                connection.cancel()
                return
            }
            self.readRequest(on: connection, buffer: current, timeout: timeout)
        }
    }

    private func replyRaw(status: String, extra: String, on connection: NWConnection) {
        let raw = "HTTP/1.1 \(status)\r\n\(extra)Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
        connection.send(content: Data(raw.utf8), completion: .contentProcessed { _ in connection.cancel() })
    }
}
