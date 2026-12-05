package com.hackathon

import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.engine.embeddedServer
import io.ktor.server.http.content.staticResources
import io.ktor.server.netty.Netty
import io.ktor.server.routing.routing
import io.ktor.server.websocket.WebSockets

const val PORT = 8080

fun main() {
    // 0.0.0.0 so phones on the same Wi-Fi can reach the server via the laptop's LAN IP.
    embeddedServer(Netty, port = PORT, host = "0.0.0.0", module = Application::module)
        .start(wait = true)
}

fun Application.module() {
    install(WebSockets) {
        pingPeriodMillis = 15_000
        timeoutMillis = 30_000
        maxFrameSize = 64 * 1024L
    }
    routing {
        // Vite build output (npm run build). "/" opens the booth screen.
        gameSockets()
        staticResources("/", "static", index = "host.html")
    }
}
