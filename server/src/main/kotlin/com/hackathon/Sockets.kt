package com.hackathon

import io.ktor.server.routing.Route
import io.ktor.server.websocket.webSocket
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.double
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/**
 * WebSocket endpoints. This is a thin relay: it parses `type`, routes messages,
 * and forwards them. All game rules live on the host.
 */
fun Route.gameSockets(rooms: Rooms) {
    webSocket("/ws/host") {
        var room: Room? = null
        try {
            for (frame in incoming) {
                if (frame !is Frame.Text) continue
                val text = frame.readText()
                when (Msg.typeOf(text)) {
                    Msg.CREATE_ROOM -> {
                        val created = rooms.createRoom(this)
                        room = created
                        send(Frame.Text(Msg.build(Msg.ROOM_CREATED, buildJsonObject { put("room", created.code) })))
                    }

                    Msg.START -> room?.broadcastToPlayers(
                        Msg.build(Msg.GAME_STATE, buildJsonObject { put("phase", "playing") }),
                    )

                    Msg.PLAYER_STATE -> {
                        val body = Msg.body(text)
                        val player = body["player"]?.jsonPrimitive?.intOrNull ?: continue
                        val carried = body["carried"]?.jsonPrimitive?.intOrNull ?: 0
                        val max = body["max"]?.jsonPrimitive?.intOrNull ?: 0
                        val dashReady = body["dashReady"]?.jsonPrimitive?.boolean ?: true
                        room?.sendToPlayer(
                            player,
                            Msg.build(
                                Msg.PLAYER_STATE,
                                buildJsonObject {
                                    put("carried", carried)
                                    put("max", max)
                                    put("dashReady", dashReady)
                                },
                            ),
                        )
                    }

                    Msg.PLAYER_EVENT -> {
                        val body = Msg.body(text)
                        val player = body["player"]?.jsonPrimitive?.intOrNull ?: continue
                        val event = body["event"]?.jsonPrimitive?.content ?: continue
                        room?.sendToPlayer(
                            player,
                            Msg.build(Msg.PLAYER_EVENT, buildJsonObject { put("event", event) }),
                        )
                    }

                    Msg.END -> {
                        val body = Msg.body(text)
                        val scores = body["scores"]?.jsonObject
                        val awards = body["awards"]?.jsonObject
                        room?.forEachPlayer { conn ->
                            val key = conn.player.toString()
                            val score = scores?.get(key)?.jsonPrimitive?.intOrNull
                            val award = awards?.get(key)?.jsonPrimitive?.content
                            conn.send(
                                Msg.build(
                                    Msg.GAME_STATE,
                                    buildJsonObject {
                                        put("phase", "result")
                                        if (score != null) put("score", score)
                                        if (award != null) put("award", award)
                                    },
                                ),
                            )
                        }
                    }
                }
            }
        } finally {
            room?.let { rooms.onHostClosed(it) }
        }
    }

    webSocket("/ws/player") {
        var conn: PlayerConn? = null
        try {
            for (frame in incoming) {
                if (frame !is Frame.Text) continue
                val text = frame.readText()
                when (Msg.typeOf(text)) {
                    Msg.JOIN -> {
                        if (conn != null) continue
                        val body = Msg.body(text)
                        val code = body["room"]?.jsonPrimitive?.content ?: continue
                        val name = body["name"]?.jsonPrimitive?.content ?: continue
                        val room = rooms.byCode(code)
                        if (room == null) {
                            send(Frame.Text(Msg.build(Msg.ROOM_NOT_FOUND)))
                            close(CloseReason(CloseReason.Codes.NORMAL, "room not found"))
                            return@webSocket
                        }
                        val joined = room.tryJoin(name, this)
                        if (joined == null) {
                            send(Frame.Text(Msg.build(Msg.ROOM_FULL)))
                            close(CloseReason(CloseReason.Codes.NORMAL, "room full"))
                            return@webSocket
                        }
                        conn = joined
                        send(
                            Frame.Text(
                                Msg.build(
                                    Msg.JOINED,
                                    buildJsonObject {
                                        put("player", joined.player)
                                        put("color", joined.color)
                                    },
                                ),
                            ),
                        )
                        rooms.onPlayerJoined(room, joined)
                    }

                    Msg.INPUT -> {
                        val c = conn ?: continue
                        val body = Msg.body(text)
                        val dx = body["dx"]?.jsonPrimitive?.double ?: 0.0
                        val dy = body["dy"]?.jsonPrimitive?.double ?: 0.0
                        val action = body["action"]?.jsonPrimitive?.boolean ?: false
                        rooms.onInput(c, dx, dy, action)
                    }
                }
            }
        } finally {
            conn?.let { rooms.onPlayerClosed(it) }
        }
    }
}
