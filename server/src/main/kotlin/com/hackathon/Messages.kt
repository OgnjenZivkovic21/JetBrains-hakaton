package com.hackathon

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/*
 * Message protocol (CLAUDE.md section 6).
 * Mirror of web/src/shared/protocol.ts: always change both together.
 *
 * Every message is a JSON object with a "type" field. Messages are grouped by direction,
 * so the same "type" (e.g. "input") can have a different payload in each direction.
 */

val ProtocolJson = Json {
    classDiscriminator = "type"
    ignoreUnknownKeys = true
    encodeDefaults = true
    explicitNulls = false
}

@Serializable
enum class Phase {
    @SerialName("lobby") LOBBY,
    @SerialName("playing") PLAYING,
    @SerialName("result") RESULT,
}

@Serializable
enum class PlayerEventKind {
    @SerialName("hit") HIT,
    @SerialName("commit") COMMIT,
    @SerialName("full") FULL,
    @SerialName("squash") SQUASH,
    @SerialName("stun") STUN,
}

// ---------- host -> server ----------

@Serializable
sealed interface HostToServer

@Serializable @SerialName("create_room")
data object CreateRoom : HostToServer

@Serializable @SerialName("start")
data object Start : HostToServer

/** Host is back in the lobby after the result screen. */
@Serializable @SerialName("lobby")
data object BackToLobby : HostToServer

@Serializable @SerialName("player_state")
data class HostPlayerState(val player: Int, val carried: Int, val max: Int, val dashReady: Boolean) : HostToServer

@Serializable @SerialName("player_event")
data class HostPlayerEvent(val player: Int, val event: PlayerEventKind) : HostToServer

/** Keys of [scores] and [awards] are player ids as strings ("1".."4"). */
@Serializable @SerialName("end")
data class End(val scores: Map<String, Int>, val awards: Map<String, String>) : HostToServer

// ---------- server -> host ----------

@Serializable
sealed interface ServerToHost

@Serializable @SerialName("room_created")
data class RoomCreated(val room: String) : ServerToHost

@Serializable @SerialName("player_joined")
data class PlayerJoined(val player: Int, val name: String, val color: String) : ServerToHost

@Serializable @SerialName("player_left")
data class PlayerLeft(val player: Int, val name: String) : ServerToHost

@Serializable @SerialName("input")
data class HostInput(val player: Int, val dx: Double, val dy: Double, val action: Boolean) : ServerToHost

// ---------- phone -> server ----------

@Serializable
sealed interface PhoneToServer

@Serializable @SerialName("join")
data class Join(val room: String, val name: String) : PhoneToServer

/** dx, dy in -1..1, screen coordinates (+y = down). */
@Serializable @SerialName("input")
data class PhoneInput(val dx: Double, val dy: Double, val action: Boolean) : PhoneToServer

/** Lobby only (Singularity mode): move to a free slot of the other team. */
@Serializable @SerialName("switch_team")
data object SwitchTeam : PhoneToServer

// ---------- server -> phone ----------

@Serializable
sealed interface ServerToPhone

@Serializable @SerialName("joined")
data class Joined(val player: Int, val color: String) : ServerToPhone

@Serializable @SerialName("room_full")
data object RoomFull : ServerToPhone

@Serializable @SerialName("room_not_found")
data object RoomNotFound : ServerToPhone

/** switch_team refused: the other team has no free slot (or a round is running). */
@Serializable @SerialName("team_full")
data object TeamFull : ServerToPhone

@Serializable @SerialName("game_state")
data class GameState(val phase: Phase, val score: Int? = null, val award: String? = null) : ServerToPhone

@Serializable @SerialName("player_state")
data class PhonePlayerState(val carried: Int, val max: Int, val dashReady: Boolean) : ServerToPhone

@Serializable @SerialName("player_event")
data class PhonePlayerEvent(val event: PlayerEventKind) : ServerToPhone

// ---------- helpers ----------

fun encode(message: ServerToHost): String = ProtocolJson.encodeToString(ServerToHost.serializer(), message)

fun encode(message: ServerToPhone): String = ProtocolJson.encodeToString(ServerToPhone.serializer(), message)

/** Returns null for malformed or unknown messages, so a bad client can't crash a socket. */
fun decodeFromHost(text: String): HostToServer? =
    runCatching { ProtocolJson.decodeFromString(HostToServer.serializer(), text) }.getOrNull()

fun decodeFromPhone(text: String): PhoneToServer? =
    runCatching { ProtocolJson.decodeFromString(PhoneToServer.serializer(), text) }.getOrNull()
