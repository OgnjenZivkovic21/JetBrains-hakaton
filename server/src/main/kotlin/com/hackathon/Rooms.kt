package com.hackathon

import io.ktor.websocket.Frame
import io.ktor.websocket.WebSocketSession
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArraySet

/** Singularity mode: up to 3v3. */
const val MAX_PLAYERS = 6
const val MAX_NAME_LENGTH = 12

/** Slot colors 1..6 = team colors: odd slots Team Pink, even slots Team Blue (web/src/shared/characters.ts). */
val SLOT_COLORS = listOf("#FF318C", "#087CFA", "#FF318C", "#087CFA", "#FF318C", "#087CFA")

/** Letters that are hard to confuse when typed or read aloud (no I, O). */
private const val CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ"

class PlayerConn(val id: Int, val name: String, val color: String, val session: WebSocketSession)

class Room(val code: String, val host: WebSocketSession) {
    private val mutex = Mutex()
    private val slots = arrayOfNulls<PlayerConn>(MAX_PLAYERS)
    /** Logged-in admin panels of this room. */
    val admins = CopyOnWriteArraySet<WebSocketSession>()

    /** Last phase announced by the host, sent to phones that join late. */
    @Volatile
    var phase: Phase = Phase.LOBBY

    /** Set when the host leaves; a closed room accepts no more players. */
    @Volatile
    var closed: Boolean = false
        private set

    /** Returns the new player, or null if the room is full or closed (check [closed] to tell them apart). */
    suspend fun join(name: String, session: WebSocketSession): PlayerConn? = mutex.withLock {
        if (closed) return null
        val index = slots.indexOfFirst { it == null }
        if (index < 0) return null
        PlayerConn(index + 1, name, SLOT_COLORS[index], session).also { slots[index] = it }
    }

    /**
     * Lobby only: moves the player to the first free slot of the other team (odd slots vs even slots).
     * Returns the player in the new slot, or null if there is none or a round is running.
     */
    suspend fun switchTeam(player: PlayerConn): PlayerConn? = mutex.withLock {
        if (closed || phase != Phase.LOBBY || slots[player.id - 1] !== player) return null
        val index = slots.indices.firstOrNull { it % 2 != (player.id - 1) % 2 && slots[it] == null } ?: return null
        slots[player.id - 1] = null
        PlayerConn(index + 1, player.name, SLOT_COLORS[index], player.session).also { slots[index] = it }
    }

    suspend fun leave(player: PlayerConn) = mutex.withLock {
        if (slots[player.id - 1] === player) slots[player.id - 1] = null
    }

    suspend fun player(id: Int): PlayerConn? = mutex.withLock { slots.getOrNull(id - 1) }

    suspend fun players(): List<PlayerConn> = mutex.withLock { slots.filterNotNull() }

    /** Marks the room closed and returns the players that were still in it. */
    suspend fun close(): List<PlayerConn> = mutex.withLock {
        closed = true
        slots.filterNotNull()
    }

    suspend fun sendToHost(message: ServerToHost) = host.sendSafely(encode(message))

    suspend fun sendToAdmins(message: ServerToAdmin) {
        val text = encode(message)
        for (admin in admins) admin.sendSafely(text)
    }
}

object Rooms {
    private val rooms = ConcurrentHashMap<String, Room>()

    fun create(host: WebSocketSession): Room {
        while (true) {
            val code = (1..4).map { CODE_LETTERS.random() }.joinToString("")
            val room = Room(code, host)
            if (rooms.putIfAbsent(code, room) == null) return room
        }
    }

    fun find(code: String): Room? = rooms[code.trim().uppercase()]

    /** The only open room, if exactly one is open (the admin panel then needs no room code). */
    fun only(): Room? = rooms.values.filter { !it.closed }.singleOrNull()

    fun remove(room: Room) {
        rooms.remove(room.code, room)
    }

    fun count(): Int = rooms.size
}

/** Sends a text frame, ignoring sockets that are already closed. */
suspend fun WebSocketSession.sendSafely(text: String) {
    runCatching { send(Frame.Text(text)) }
}

suspend fun PlayerConn.send(message: ServerToPhone) = session.sendSafely(encode(message))
