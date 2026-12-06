package com.hackathon

import io.ktor.http.ContentType
import io.ktor.server.application.Application
import io.ktor.server.application.ApplicationStarted
import io.ktor.server.application.install
import io.ktor.server.engine.embeddedServer
import io.ktor.server.http.content.staticResources
import io.ktor.server.netty.Netty
import io.ktor.server.response.respondText
import io.ktor.server.routing.get
import io.ktor.server.routing.routing
import io.ktor.server.websocket.WebSockets
import org.slf4j.LoggerFactory
import java.net.Inet4Address
import java.net.NetworkInterface

/** Port: PORT env variable (cloud hosts set it), else 8080. */
val PORT: Int = System.getenv("PORT")?.toIntOrNull() ?: 8080

/**
 * Public address of this server when players are on different networks (a cloud host or a tunnel),
 * e.g. https://air-arena.example.com. The booth screen puts it in the QR code, so the booth itself
 * can stay on http://localhost:8080. Unset = same network: the QR code uses the booth page's address.
 */
val PUBLIC_URL: String? = System.getenv("PUBLIC_URL")?.trim()?.trimEnd('/')?.takeIf { it.startsWith("http") }

/**
 * PIN of the admin panel (admin.html): the ADMIN_PIN env variable, else a random 6-digit PIN
 * printed at startup (a new one on every start).
 */
val ADMIN_PIN_FROM_ENV: Boolean = !System.getenv("ADMIN_PIN").isNullOrBlank()
val ADMIN_PIN: String = System.getenv("ADMIN_PIN")?.trim()?.takeIf { it.isNotEmpty() }
    ?: (100_000..999_999).random().toString()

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
        adminSocket()
        // Read by the booth screen (net.ts) to build the QR code link.
        get("/api/config") {
            val url = PUBLIC_URL?.let { "\"" + it.replace("\"", "") + "\"" } ?: "null"
            call.respondText("{\"publicUrl\":$url}", ContentType.Application.Json)
        }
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
    val pinNote = if (ADMIN_PIN_FROM_ENV) "PIN from ADMIN_PIN" else "PIN $ADMIN_PIN (random, set ADMIN_PIN to fix it)"
    val adminBase = PUBLIC_URL ?: lanAddresses().firstOrNull()?.let { "http://$it:$PORT" } ?: "http://localhost:$PORT"
    log.info("Admin panel: $adminBase/admin.html  ($pinNote)")
    if (PUBLIC_URL != null) {
        log.info("Public URL: $PUBLIC_URL  (phones join through it from any network)")
        log.info("Booth screen: open http://localhost:$PORT/ or $PUBLIC_URL/")
        return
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
