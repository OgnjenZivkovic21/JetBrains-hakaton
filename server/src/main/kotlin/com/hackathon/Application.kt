package com.hackathon

import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.install
import io.ktor.server.engine.embeddedServer
import io.ktor.server.http.content.staticResources
import io.ktor.server.netty.Netty
import io.ktor.server.routing.routing
import io.ktor.server.websocket.WebSockets
import org.slf4j.LoggerFactory
import java.net.Inet4Address
import java.net.NetworkInterface

const val PORT = 8080

private val log = LoggerFactory.getLogger("Application")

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
        gameSockets()
        // Vite build output (npm run build). "/" opens the booth screen.
        staticResources("/", "static", index = "host.html")
    }
    monitor.subscribe(ApplicationStarted) { printBoothHelp() }
}

/** Tells whoever starts the server which URL to open on the booth screen. */
private fun printBoothHelp() {
    if (Thread.currentThread().contextClassLoader.getResource("static/host.html") == null) {
        log.warn("No web build found. Run 'cd web && npm run build' first, or use the Vite dev server (npm run dev).")
    }
    val urls = lanAddresses().map { "http://$it:$PORT/" }
    if (urls.isEmpty()) {
        log.warn("No LAN address found: phones can't connect. Join a Wi-Fi network or start a phone hotspot.")
    } else {
        log.info("Booth screen: open ${urls.joinToString("  or  ")}  (not localhost, the QR code uses this address)")
    }
}

/** IPv4 addresses of active, non-virtual network interfaces (Wi-Fi, Ethernet, hotspot). */
fun lanAddresses(): List<String> = runCatching {
    NetworkInterface.getNetworkInterfaces().toList()
        .filter { it.isUp && !it.isLoopback && !it.isVirtual && !it.name.startsWith("docker") && !it.name.startsWith("br-") && !it.name.startsWith("veth") }
        .flatMap { it.inetAddresses.toList() }
        .filterIsInstance<Inet4Address>()
        .filter { !it.isLoopbackAddress && !it.isLinkLocalAddress }
        .map { it.hostAddress }
        .distinct()
}.getOrDefault(emptyList())
