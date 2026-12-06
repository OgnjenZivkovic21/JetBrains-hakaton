package com.hackathon

import io.ktor.server.routing.Route
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import kotlinx.coroutines.delay
import org.slf4j.LoggerFactory
import java.security.MessageDigest

private val log = LoggerFactory.getLogger("Sockets")

/**
 * The server is a dumb relay (CLAUDE.md section 3): it manages rooms and slots
 * and forwards messages. No game rules here.
 */
fun Route.gameSockets() {
    webSocket("/ws/host") {
        var room: Room? = null
        try {
            for (frame in incoming) {
                if (frame !is Frame.Text) continue
                val message = decodeFromHost(frame.readText()) ?: continue
                if (message is CreateRoom) {
                    if (room == null) {
                        room = Rooms.create(this).also { sendSafely(encode(RoomCreated(it.code))) }
                        log.info("Room ${room.code} created (${Rooms.count()} open)")
                    }
                    continue
                }
                room?.let { handleHostMessage(it, message) }
            }
        } finally {
            room?.let { closed ->
                Rooms.remove(closed)
                log.info("Room ${closed.code} closed")
                for (player in closed.close()) {
                    runCatching { player.session.close(CloseReason(CloseReason.Codes.GOING_AWAY, "Host left")) }
                }
                for (admin in closed.admins) {
                    runCatching { admin.close(CloseReason(CloseReason.Codes.GOING_AWAY, "Host left")) }
                }
            }
        }
    }

    webSocket("/ws/player") {
        var room: Room? = null
        var player: PlayerConn? = null
        try {
            for (frame in incoming) {
                if (frame !is Frame.Text) continue
                when (val message = decodeFromPhone(frame.readText())) {
                    is Join -> {
                        if (player != null) continue
                        val found = Rooms.find(message.room)
                        if (found == null) {
                            sendSafely(encode(RoomNotFound))
                            continue
                        }
                        val name = message.name.trim().take(MAX_NAME_LENGTH).ifEmpty { "Agent" }
                        val joined = found.join(name, this)
                        if (joined == null) {
                            sendSafely(encode(if (found.closed) RoomNotFound else RoomFull))
                            continue
                        }
                        room = found
                        player = joined
                        joined.send(Joined(joined.id, joined.color))
                        joined.send(GameState(found.phase))
                        found.sendToHost(PlayerJoined(joined.id, joined.name, joined.color))
                        log.info("Player ${joined.id} '${joined.name}' joined ${found.code}")
                    }
                    is PhoneInput -> {
                        val r = room ?: continue
                        val p = player ?: continue
                        if (r.closed) continue
                        r.sendToHost(
                            HostInput(p.id, message.dx.clampUnit(), message.dy.clampUnit(), message.action),
                        )
                    }
                    is SwitchTeam -> {
                        val r = room ?: continue
                        val old = player ?: continue
                        val moved = r.switchTeam(old)
                        if (moved == null) {
                            sendSafely(encode(TeamFull))
                            continue
                        }
                        player = moved
                        moved.send(Joined(moved.id, moved.color))
                        moved.send(GameState(r.phase))
                        r.sendToHost(PlayerLeft(old.id, old.name))
                        r.sendToHost(PlayerJoined(moved.id, moved.name, moved.color))
                        log.info("Player '${moved.name}' switched ${old.id} -> ${moved.id} in ${r.code}")
                    }
                    null -> Unit
                }
            }
        } finally {
            val r = room
            val p = player
            if (r != null && p != null) {
                r.leave(p)
                r.sendToHost(PlayerLeft(p.id, p.name))
                log.info("Player ${p.id} '${p.name}' left ${r.code}")
            }
        }
    }
}

/** Wrong PINs before the admin socket is closed, and the pause after each one (slows down guessing). */
private const val ADMIN_MAX_TRIES = 5
private const val ADMIN_WRONG_PIN_DELAY_MS = 800L

/**
 * Admin panel (admin.html on a staff phone): logs in with ADMIN_PIN, then its settings and actions
 * are relayed to the host, and the host's admin_state back to it. Kicking a player is the only
 * thing the server does itself (it closes that phone's socket).
 */
fun Route.adminSocket() {
    webSocket("/ws/admin") {
        var room: Room? = null
        var tries = 0
        try {
            for (frame in incoming) {
                if (frame !is Frame.Text) continue
                when (val message = decodeFromAdmin(frame.readText())) {
                    is AdminAuth -> {
                        if (room != null) continue
                        if (!pinMatches(message.pin)) {
                            tries++
                            delay(ADMIN_WRONG_PIN_DELAY_MS)
                            sendSafely(encode(AdminDenied("pin")))
                            if (tries >= ADMIN_MAX_TRIES) {
                                close(CloseReason(CloseReason.Codes.VIOLATED_POLICY, "Too many wrong PINs"))
                                return@webSocket
                            }
                            continue
                        }
                        val found = if (message.room.isBlank()) Rooms.only() else Rooms.find(message.room)
                        if (found == null || found.closed) {
                            sendSafely(encode(AdminDenied("room")))
                            continue
                        }
                        room = found
                        found.admins.add(this)
                        sendSafely(encode(AdminOk(found.code)))
                        found.sendToHost(AdminJoined)
                        log.info("Admin joined ${found.code}")
                    }
                    is AdminSettings -> room?.sendToHost(ToHostAdminSettings(message.settings))
                    is AdminAction -> room?.sendToHost(ToHostAdminAction(message.action.take(32)))
                    is AdminKick -> {
                        val r = room ?: continue
                        val target = r.player(message.player) ?: continue
                        target.send(Kicked)
                        runCatching { target.session.close(CloseReason(CloseReason.Codes.NORMAL, "Removed by an admin")) }
                        log.info("Admin removed player ${target.id} '${target.name}' from ${r.code}")
                    }
                    null -> Unit
                }
            }
        } finally {
            room?.admins?.remove(this)
        }
    }
}

private fun pinMatches(pin: String): Boolean =
    MessageDigest.isEqual(pin.trim().toByteArray(), ADMIN_PIN.toByteArray())

private suspend fun handleHostMessage(room: Room, message: HostToServer) {
    when (message) {
        is CreateRoom -> Unit
        is Start -> broadcastPhase(room, Phase.PLAYING)
        is BackToLobby -> broadcastPhase(room, Phase.LOBBY)
        is End -> {
            room.phase = Phase.RESULT
            for (player in room.players()) {
                val key = player.id.toString()
                player.send(GameState(Phase.RESULT, message.scores[key], message.awards[key]))
            }
        }
        is HostPlayerState -> room.player(message.player)
            ?.send(PhonePlayerState(message.carried, message.max, message.dashReady))
        is HostPlayerEvent -> room.player(message.player)?.send(PhonePlayerEvent(message.event))
        is HostAdminState -> room.sendToAdmins(AdminState(message.state))
    }
}

private suspend fun broadcastPhase(room: Room, phase: Phase) {
    room.phase = phase
    for (player in room.players()) player.send(GameState(phase))
}

private fun Double.clampUnit(): Double = if (isNaN()) 0.0 else coerceIn(-1.0, 1.0)
