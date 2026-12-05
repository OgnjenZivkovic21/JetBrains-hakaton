package com.hackathon

import io.ktor.websocket.Frame
import io.ktor.websocket.WebSocketSession
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.ConcurrentHashMap

class Player(
    val slot: Int,
    val name: String,
    val session: WebSocketSession,
) {
    val color: String = PLAYER_COLORS.getValue(slot)
}

/** One booth screen (host) and up to [MAX_PLAYERS] phones. Holds no game rules, only who is connected. */
class Room(val code: String, val host: WebSocketSession) {
    private val mutex = Mutex()
    private val players = mutableMapOf<Int, Player>()

    /** Last phase announced by the host, so late joiners get the right status. */
    @Volatile
    var phase: String = Phase.LOBBY

    /** Takes the lowest free slot, or returns null if the room is full. */
    suspend fun addPlayer(name: String, session: WebSocketSession): Player? = mutex.withLock {
        val slot = (1..MAX_PLAYERS).firstOrNull { it !in players } ?: return null
        Player(slot, name, session).also { players[slot] = it }
    }

    suspend fun removePlayer(player: Player): Boolean = mutex.withLock {
        players.remove(player.slot, player)
    }

    suspend fun players(): List<Player> = mutex.withLock { players.values.toList() }

    suspend fun sendToHost(text: String) {
        runCatching { host.send(Frame.Text(text)) }
    }
}

class RoomRegistry {
    private val rooms = ConcurrentHashMap<String, Room>()

    fun create(host: WebSocketSession): Room {
        while (true) {
            val code = randomCode()
            val room = Room(code, host)
            if (rooms.putIfAbsent(code, room) == null) return room
        }
    }

    fun find(code: String): Room? = rooms[code.trim().uppercase()]

    fun remove(room: Room) {
        rooms.remove(room.code, room)
    }

    private fun randomCode(): String = buildString {
        repeat(CODE_LENGTH) { append(CODE_LETTERS.random()) }
    }

    private companion object {
        const val CODE_LENGTH = 4

        // No I or O: easy to read off a screen and type on a phone.
        const val CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"
    }
}
