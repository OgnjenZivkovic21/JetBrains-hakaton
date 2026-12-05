package com.hackathon

import io.ktor.server.application.Application
import io.ktor.server.application.install
import io.ktor.server.engine.embeddedServer
import io.ktor.server.http.content.staticResources
import io.ktor.server.netty.Netty
import io.ktor.server.routing.routing
import io.ktor.server.websocket.WebSockets
import io.ktor.server.websocket.pingPeriod
import io.ktor.server.websocket.timeout
import kotlin.time.Duration.Companion.seconds

const val PORT = 8080

fun main() {
    // 0.0.0.0 so phones on the same Wi-Fi can reach the booth laptop.
    embeddedServer(Netty, port = PORT, host = "0.0.0.0", module = Application::module)
        .start(wait = true)
}

fun Application.module() {
    install(WebSockets) {
        pingPeriod = 15.seconds
        timeout = 30.seconds
        maxFrameSize = 64 * 1024L
        masking = false
    }

    val rooms = RoomRegistry()

    routing {
        // Vite build output (web/ -> server/src/main/resources/static). "/" opens the booth screen.
        staticResources("/", "static", index = "host.html")
        socketRoutes(rooms)
    }
}
