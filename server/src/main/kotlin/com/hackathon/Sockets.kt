package com.hackathon

import io.ktor.server.routing.Route
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.DefaultWebSocketSession
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.put
import org.slf4j.LoggerFactory

private val log = LoggerFactory.getLogger("Sockets")

private const val MAX_NAME_LENGTH = 16

fun Route.socketRoutes(rooms: RoomRegistry) {
    webSocket("/ws/host") { handleHost(rooms) }
    webSocket("/ws/player") { handlePlayer(rooms) }
}

/** Booth screen. The room lives exactly as long as this socket. */
private suspend fun DefaultWebSocketSession.handleHost(rooms: RoomRegistry) {
    var room: Room? = null
    try {
        for (frame in incoming) {
            val msg = (frame as? Frame.Text)?.let { parseMessage(it.readText()) } ?: continue
            when (msg.type) {
                MsgType.CREATE_ROOM -> if (room == null) {
                    room = rooms.create(this).also {
                        log.info("Room {} created", it.code)
                        send(Frame.Text(message(MsgType.ROOM_CREATED) { put("room", it.code) }))
                    }
                }

                MsgType.START -> room?.let { r ->
                    r.phase = Phase.PLAYING
                    r.players().forEach { it.sendGameState(Phase.PLAYING) }
                }

                MsgType.END -> room?.let { r ->
                    r.phase = Phase.RESULT
                    val scores = parseScores(msg)
                    r.players().forEach { it.sendGameState(Phase.RESULT, scores[it.slot] ?: 0) }
                }
            }
        }
    } finally {
        room?.let { r ->
            rooms.remove(r)
            log.info("Room {} closed", r.code)
            r.players().forEach { player ->
                runCatching {
                    player.session.send(Frame.Text(message(MsgType.ROOM_NOT_FOUND)))
                    player.session.close(CloseReason(CloseReason.Codes.GOING_AWAY, "Host left"))
                }
            }
        }
    }
}

/** Phone controller. The first useful message must be `join`; after that only `input` is relayed. */
private suspend fun DefaultWebSocketSession.handlePlayer(rooms: RoomRegistry) {
    var room: Room? = null
    var player: Player? = null
    try {
        for (frame in incoming) {
            val msg = (frame as? Frame.Text)?.let { parseMessage(it.readText()) } ?: continue
            when (msg.type) {
                MsgType.JOIN -> if (player == null) {
                    val r = msg.string("room")?.let(rooms::find)
                    if (r == null) {
                        send(Frame.Text(message(MsgType.ROOM_NOT_FOUND)))
                        continue
                    }
                    val name = cleanName(msg.string("name"))
                    val p = r.addPlayer(name, this)
                    if (p == null) {
                        send(Frame.Text(message(MsgType.ROOM_FULL)))
                        continue
                    }
                    room = r
                    player = p
                    log.info("Room {}: player {} '{}' joined", r.code, p.slot, p.name)
                    send(Frame.Text(message(MsgType.JOINED) {
                        put("player", p.slot)
                        put("color", p.color)
                    }))
                    p.sendGameState(r.phase)
                    r.sendToHost(message(MsgType.PLAYER_JOINED) {
                        put("player", p.slot)
                        put("name", p.name)
                        put("color", p.color)
                    })
                }

                MsgType.INPUT -> {
                    val r = room ?: continue
                    val p = player ?: continue
                    r.sendToHost(relayInput(msg, p.slot))
                }
            }
        }
    } finally {
        val r = room
        val p = player
        if (r != null && p != null && r.removePlayer(p)) {
            log.info("Room {}: player {} '{}' left", r.code, p.slot, p.name)
            r.sendToHost(message(MsgType.PLAYER_LEFT) {
                put("player", p.slot)
                put("name", p.name)
            })
        }
    }
}

private fun relayInput(msg: JsonObject, slot: Int): String = message(MsgType.INPUT) {
    put("player", slot)
    put("dx", (msg.double("dx") ?: 0.0).coerceIn(-1.0, 1.0))
    put("dy", (msg.double("dy") ?: 0.0).coerceIn(-1.0, 1.0))
    put("action", msg.bool("action") ?: false)
}

private fun cleanName(raw: String?): String {
    val name = raw.orEmpty().filter { !it.isISOControl() }.trim().take(MAX_NAME_LENGTH)
    return name.ifEmpty { "Agent" }
}

private suspend fun Player.sendGameState(phase: String, score: Int? = null) {
    runCatching {
        session.send(Frame.Text(message(MsgType.GAME_STATE) {
            put("phase", phase)
            if (score != null) put("score", score)
        }))
    }
}
