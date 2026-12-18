import Foundation
import Network

final class LocalAssetServer {
    private let rootURL: URL
    private let rootPrefix: String
    private let queue = DispatchQueue(label: "xyz.caveqis.ios.server", qos: .userInitiated)
    private var listener: NWListener?
    private(set) var port: UInt16 = 0
    private static let csp =
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; " +
        "style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; " +
        "connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"

    init(rootURL: URL) {
        let resolved = rootURL.resolvingSymlinksInPath().standardizedFileURL
        self.rootURL = resolved
        self.rootPrefix = resolved.path.hasSuffix("/") ? resolved.path : resolved.path + "/"
    }

    private static let preferredPort: UInt16 = 47831

    func start(completion: @escaping (Result<UInt16, Error>) -> Void) {
        startListening(port: NWEndpoint.Port(rawValue: Self.preferredPort) ?? .any, allowFallback: true, completion: completion)
    }

    private func startListening(port preferred: NWEndpoint.Port, allowFallback: Bool, completion: @escaping (Result<UInt16, Error>) -> Void) {
        do {
            let params = NWParameters.tcp
            params.allowLocalEndpointReuse = true
            params.requiredLocalEndpoint = NWEndpoint.hostPort(host: .ipv4(.loopback), port: preferred)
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
                        DispatchQueue.main.async { completion(.success(assigned)) }
                    }
                case .failed(let error):
                    if !completed {
                        completed = true
                        listener.cancel()
                        if allowFallback && preferred != .any {
                            self.startListening(port: .any, allowFallback: false, completion: completion)
                        } else {
                            DispatchQueue.main.async { completion(.failure(error)) }
                        }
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
            if allowFallback && preferred != .any {
                startListening(port: .any, allowFallback: false, completion: completion)
            } else {
                completion(.failure(error))
            }
        }
    }

    func stop() {
        listener?.cancel()
        listener = nil
    }

    private func handle(_ connection: NWConnection) {
        connection.start(queue: queue)
        receiveRequest(on: connection, buffer: Data())
    }

    private func receiveRequest(on connection: NWConnection, buffer: Data) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] data, _, isComplete, error in
            guard let self else { return }
            var current = buffer
            if let data { current.append(data) }
            if current.count > 32768 || error != nil {
                connection.cancel()
                return
            }
            if let range = current.range(of: Data("\r\n\r\n".utf8)) {
                let headerData = current.subdata(in: 0..<range.lowerBound)
                self.respond(to: headerData, on: connection)
                return
            }
            if isComplete {
                connection.cancel()
                return
            }
            self.receiveRequest(on: connection, buffer: current)
        }
    }

    private func respond(to headerData: Data, on connection: NWConnection) {
        guard let headerText = String(data: headerData, encoding: .utf8) else {
            send(status: "400 Bad Request", mime: "text/plain; charset=utf-8", body: Data("Bad Request".utf8), on: connection)
            return
        }
        let lines = headerText.components(separatedBy: "\r\n")
        guard let firstLine = lines.first, !firstLine.isEmpty else {
            send(status: "400 Bad Request", mime: "text/plain; charset=utf-8", body: Data("Bad Request".utf8), on: connection)
            return
        }
        let parts = firstLine.split(separator: " ")
        guard parts.count >= 2, parts[0] == "GET" || parts[0] == "HEAD" else {
            send(status: "405 Method Not Allowed", mime: "text/plain; charset=utf-8", body: Data("Method Not Allowed".utf8), on: connection)
            return
        }
        var headers: [String: String] = [:]
        var duplicateSensitive = false
        for line in lines.dropFirst() {
            if let idx = line.firstIndex(of: ":") {
                let key = line[..<idx].trimmingCharacters(in: .whitespaces).lowercased()
                let val = line[line.index(after: idx)...].trimmingCharacters(in: .whitespaces)
                if headers[key] != nil && (key == "host" || key == "origin") {
                    duplicateSensitive = true
                }
                headers[key] = val
            }
        }
        let expectedHost = "127.0.0.1:\(self.port)"
        let expectedOrigin = "http://\(expectedHost)"
        if duplicateSensitive || headers["host"] != expectedHost {
            send(status: "403 Forbidden", mime: "text/plain; charset=utf-8", body: Data("Forbidden".utf8), on: connection)
            return
        }
        if let origin = headers["origin"], origin != expectedOrigin {
            send(status: "403 Forbidden", mime: "text/plain; charset=utf-8", body: Data("Forbidden".utf8), on: connection)
            return
        }

        let isHead = parts[0] == "HEAD"
        let rawTarget = String(parts[1])
        let pathOnly = rawTarget.split(separator: "?", maxSplits: 1).first.map(String.init) ?? "/"
        guard let decoded = pathOnly.removingPercentEncoding else {
            send(status: "400 Bad Request", mime: "text/plain; charset=utf-8", body: Data("Bad Request".utf8), on: connection)
            return
        }
        let relative = (decoded == "/" || decoded.isEmpty) ? "index.html" : String(decoded.drop(while: { $0 == "/" }))

        if relative.contains("..") || relative.contains("\\") || relative.contains("\0") {
            send(status: "403 Forbidden", mime: "text/plain; charset=utf-8", body: Data("Forbidden".utf8), on: connection)
            return
        }

        let fileURL = rootURL.appendingPathComponent(relative).resolvingSymlinksInPath().standardizedFileURL
        var isDirectory: ObjCBool = false
        guard fileURL.path.hasPrefix(rootPrefix),
              FileManager.default.fileExists(atPath: fileURL.path, isDirectory: &isDirectory),
              !isDirectory.boolValue,
              let body = try? Data(contentsOf: fileURL) else {
            send(status: "404 Not Found", mime: "text/plain; charset=utf-8", body: Data("Not Found".utf8), on: connection)
            return
        }

        let mime = Self.mimeType(for: fileURL.pathExtension.lowercased())
        send(status: "200 OK", mime: mime, body: body, headOnly: isHead, on: connection)
    }

    private func send(status: String, mime: String, body: Data, headOnly: Bool = false, on connection: NWConnection) {
        let header =
            "HTTP/1.1 \(status)\r\n" +
            "Content-Type: \(mime)\r\n" +
            "Content-Length: \(body.count)\r\n" +
            "Content-Security-Policy: \(Self.csp)\r\n" +
            "X-Content-Type-Options: nosniff\r\n" +
            "X-Frame-Options: DENY\r\n" +
            "Referrer-Policy: no-referrer\r\n" +
            "Cache-Control: no-cache\r\n" +
            "Connection: close\r\n\r\n"
        var payload = Data(header.utf8)
        if !headOnly {
            payload.append(body)
        }
        connection.send(content: payload, completion: .contentProcessed { _ in
            connection.cancel()
        })
    }

    private static func mimeType(for ext: String) -> String {
        switch ext {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "wasm": return "application/wasm"
        case "py": return "text/x-python; charset=utf-8"
        case "png": return "image/png"
        case "svg": return "image/svg+xml"
        case "webp": return "image/webp"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "ttf": return "font/ttf"
        case "zip", "whl": return "application/zip"
        default: return "application/octet-stream"
        }
    }
}
