package com.hackathon

import io.ktor.server.websocket.DefaultWebSocketServerSession
import io.ktor.websocket.CloseReason
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.concurrent.ConcurrentHashMap

/** Slot colors, 1-indexed. Must mirror `SLOT_COLORS` in `web/src/shared/protocol.ts`. */
val SLOT_COLORS = listOf("#FF318C", "#21D789", "#087CFA", "#FCF84A")

/** A phone connected to a room and assigned a player slot. */
class PlayerConn(
    val session: DefaultWebSocketServerSession,
    val player: Int,
    val name: String,
    val color: String,
) {
    var room: Room? = null

    suspend fun send(text: String) {
        try {
            session.send(Frame.Text(text))
        } catch (_: Exception) {
            // Connection already gone; ignore.
        }
    }

    suspend fun close() {
        try {
            session.close(CloseReason(CloseReason.Codes.NORMAL, "closed by server"))
        } catch (_: Exception) {
            // Ignore.
        }
    }
}

/** One booth room: a host plus up to 4 players. */
class Room(val code: String, val host: DefaultWebSocketServerSession) {
    private val mutex = Mutex()
    private val players = LinkedHashMap<Int, PlayerConn>()

    val playerCount: Int get() = players.size

    /** Assigns the next free slot (1..4); returns null when the room is full. */
    suspend fun tryJoin(name: String, session: DefaultWebSocketServerSession): PlayerConn? = mutex.withLock {
        val slot = (1..4).firstOrNull { it !in players } ?: return@withLock null
        val conn = PlayerConn(session, slot, name, SLOT_COLORS[slot - 1])
        conn.room = this
        players[slot] = conn
        conn
    }

    suspend fun remove(player: Int): PlayerConn? = mutex.withLock { players.remove(player) }

    suspend fun sendToHost(text: String) {
        try {
            host.send(Frame.Text(text))
        } catch (_: Exception) {
            // Ignore.
        }
    }

    suspend fun sendToPlayer(player: Int, text: String) = players[player]?.send(text)

    suspend fun broadcastToPlayers(text: String) = players.values.toList().forEach { it.send(text) }

    suspend fun forEachPlayer(action: suspend (PlayerConn) -> Unit) =
        players.values.toList().forEach { action(it) }

    suspend fun closeAllPlayers() = players.values.toList().forEach { it.close() }
}

/** Global room registry and relay logic. No game rules live here. */
class Rooms {
    private val rooms = ConcurrentHashMap<String, Room>()
    private val hostRooms = ConcurrentHashMap<DefaultWebSocketServerSession, Room>()

    private fun newCode(): String {
        while (true) {
            val code = (0 until 4).map { ('A'..'Z').random() }.joinToString("")
            if (!rooms.containsKey(code)) return code
        }
    }

    /** Creates a room for the given host session and remembers the mapping. */
    fun createRoom(host: DefaultWebSocketServerSession): Room {
        val room = Room(newCode(), host)
        rooms[room.code] = room
        hostRooms[host] = room
        return room
    }

    fun byCode(code: String): Room? = rooms[code.uppercase()]

    /** A player joined: tell the host. */
    suspend fun onPlayerJoined(room: Room, conn: PlayerConn) {
        room.sendToHost(
            Msg.build(
                Msg.PLAYER_JOINED,
                buildJsonObject {
                    put("player", conn.player)
                    put("name", conn.name)
                    put("color", conn.color)
                },
            ),
        )
    }

    /** Forward phone input to the host, adding the player id. */
    suspend fun onInput(conn: PlayerConn, dx: Double, dy: Double, action: Boolean) {
        val room = conn.room ?: return
        room.sendToHost(
            Msg.build(
                Msg.INPUT,
                buildJsonObject {
                    put("player", conn.player)
                    put("dx", dx)
                    put("dy", dy)
                    put("action", action)
                },
            ),
        )
    }

    /** A phone disconnected: drop it and tell the host. */
    suspend fun onPlayerClosed(conn: PlayerConn) {
        val room = conn.room ?: return
        conn.room = null
        room.remove(conn.player)
        room.sendToHost(
            Msg.build(
                Msg.PLAYER_LEFT,
                buildJsonObject {
                    put("player", conn.player)
                    put("name", conn.name)
                },
            ),
        )
    }

    /** The host closed: tear down the whole room. */
    suspend fun onHostClosed(room: Room) {
        rooms.remove(room.code)
        hostRooms.remove(room.host)
        room.forEachPlayer { it.room = null }
        room.closeAllPlayers()
    }
}
