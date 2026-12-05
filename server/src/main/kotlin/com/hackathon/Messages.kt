package com.hackathon

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/**
 * JSON protocol helpers. Every message is a JSON object with a `type` field.
 * This file mirrors `web/src/shared/protocol.ts` — change both together.
 */
object Msg {
    // Message types (must mirror web/src/shared/protocol.ts).
    const val CREATE_ROOM = "create_room"
    const val ROOM_CREATED = "room_created"
    const val JOIN = "join"
    const val JOINED = "joined"
    const val ROOM_FULL = "room_full"
    const val ROOM_NOT_FOUND = "room_not_found"
    const val PLAYER_JOINED = "player_joined"
    const val PLAYER_LEFT = "player_left"
    const val INPUT = "input"
    const val START = "start"
    const val PLAYER_STATE = "player_state"
    const val PLAYER_EVENT = "player_event"
    const val END = "end"
    const val GAME_STATE = "game_state"

    val json = Json { ignoreUnknownKeys = true }

    /** Returns the `type` field of a JSON message, or null if it is missing/invalid. */
    fun typeOf(text: String): String? = runCatching {
        json.parseToJsonElement(text).jsonObject["type"]?.jsonPrimitive?.content
    }.getOrNull()

    /** Builds a `{"type": "...", ...body}` JSON string. */
    fun build(type: String, body: JsonObject = JsonObject(emptyMap())): String =
        buildJsonObject {
            put("type", type)
            body.forEach { (key, value) -> put(key, value) }
        }.toString()

    fun body(text: String): JsonObject = runCatching {
        json.parseToJsonElement(text).jsonObject
    }.getOrDefault(JsonObject(emptyMap()))
}
