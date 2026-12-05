package com.hackathon

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonObjectBuilder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.put

/**
 * Message protocol. Mirror of web/src/shared/protocol.ts: always change both together
 * (and the protocol table in CLAUDE.md).
 */
object MsgType {
    // host -> server
    const val CREATE_ROOM = "create_room"
    const val START = "start"
    const val END = "end"

    // server -> host
    const val ROOM_CREATED = "room_created"
    const val PLAYER_JOINED = "player_joined"
    const val PLAYER_LEFT = "player_left"

    // phone -> server
    const val JOIN = "join"

    // phone -> server and server -> host
    const val INPUT = "input"

    // server -> phone
    const val JOINED = "joined"
    const val ROOM_FULL = "room_full"
    const val ROOM_NOT_FOUND = "room_not_found"
    const val GAME_STATE = "game_state"
}

object Phase {
    const val LOBBY = "lobby"
    const val PLAYING = "playing"
    const val RESULT = "result"
}

const val MAX_PLAYERS = 4

/** Player colors by slot (1..4). */
val PLAYER_COLORS = mapOf(
    1 to "#FF318C",
    2 to "#21D789",
    3 to "#087CFA",
    4 to "#FCF84A",
)

val json = Json { ignoreUnknownKeys = true }

/** Parses a text frame into a JSON object, or null if it is not a JSON object with a `type`. */
fun parseMessage(text: String): JsonObject? = runCatching {
    json.parseToJsonElement(text).jsonObject.takeIf { it.type != null }
}.getOrNull()

val JsonObject.type: String? get() = string("type")

fun JsonObject.string(key: String): String? =
    (this[key] as? JsonPrimitive)?.takeIf { it.isString }?.content

fun JsonObject.double(key: String): Double? = (this[key] as? JsonPrimitive)?.doubleOrNull

fun JsonObject.bool(key: String): Boolean? = (this[key] as? JsonPrimitive)?.booleanOrNull

/** Builds a message string: `message("joined") { put("player", 1) }`. */
fun message(type: String, body: JsonObjectBuilder.() -> Unit = {}): String =
    buildJsonObject {
        put("type", type)
        body()
    }.toString()

/** Reads `scores` from an `end` message: `{"1": 12, "2": 7}` -> map of slot to score. */
fun parseScores(msg: JsonObject): Map<Int, Int> {
    val scores = msg["scores"] as? JsonObject ?: return emptyMap()
    return scores.mapNotNull { (key, value: JsonElement) ->
        val slot = key.toIntOrNull() ?: return@mapNotNull null
        val score = (value as? JsonPrimitive)?.intOrNull
            ?: (value as? JsonPrimitive)?.doubleOrNull?.toInt()
            ?: return@mapNotNull null
        slot to score
    }.toMap()
}
