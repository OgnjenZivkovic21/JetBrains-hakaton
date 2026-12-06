package com.hackathon

import io.ktor.client.HttpClient
import io.ktor.client.plugins.websocket.DefaultClientWebSocketSession
import io.ktor.client.plugins.websocket.WebSockets
import io.ktor.client.plugins.websocket.webSocketSession
import io.ktor.server.testing.ApplicationTestBuilder
import io.ktor.server.testing.testApplication
import io.ktor.websocket.Frame
import io.ktor.websocket.close
import io.ktor.websocket.readText
import kotlinx.coroutines.flow.filterIsInstance
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

private const val TIMEOUT_MS = 5_000L

private fun ApplicationTestBuilder.wsClient(): HttpClient = createClient { install(WebSockets) }

private fun withServer(block: suspend ApplicationTestBuilder.(HttpClient) -> Unit) = testApplication {
    application { module() }
    block(wsClient())
}

private suspend fun DefaultClientWebSocketSession.sendJson(json: String) = send(Frame.Text(json))

/** Next text frame as a JSON object. */
private suspend fun DefaultClientWebSocketSession.next(): JsonObject = withTimeout(TIMEOUT_MS) {
    val frame = incoming.receiveAsFlow().filterIsInstance<Frame.Text>().first()
    Json.parseToJsonElement(frame.readText()).jsonObject
}

private val JsonObject.type: String get() = getValue("type").jsonPrimitive.content

private suspend fun DefaultClientWebSocketSession.expect(type: String): JsonObject =
    next().also { assertEquals(type, it.type, "unexpected message $it") }

/** Opens a host socket and returns it with its room code. */
private suspend fun HttpClient.host(): Pair<DefaultClientWebSocketSession, String> {
    val host = webSocketSession("/ws/host")
    host.sendJson("""{"type":"create_room"}""")
    val room = host.expect("room_created").getValue("room").jsonPrimitive.content
    return host to room
}

/** Opens a phone socket, joins and consumes `joined` + `game_state`. Returns the socket and the `joined` message. */
private suspend fun HttpClient.phone(room: String, name: String): Pair<DefaultClientWebSocketSession, JsonObject> {
    val phone = webSocketSession("/ws/player")
    phone.sendJson("""{"type":"join","room":"$room","name":"$name"}""")
    val joined = phone.expect("joined")
    phone.expect("game_state")
    return phone to joined
}

class SocketsTest {
    @Test
    fun `host creates a room with a 4 letter code`() = withServer { client ->
        val (_, room) = client.host()
        assertTrue(Regex("[A-Z]{4}").matches(room), "bad room code $room")
        assertNotNull(Rooms.find(room))
        assertNotNull(Rooms.find(room.lowercase()), "codes are case-insensitive")
    }

    @Test
    fun `phone joins and both sides are notified`() = withServer { client ->
        val (host, room) = client.host()
        val phone = client.webSocketSession("/ws/player")
        phone.sendJson("""{"type":"join","room":"${room.lowercase()}","name":"  Ada Lovelace the 1st  "}""")

        val joined = phone.expect("joined")
        assertEquals(1, joined.getValue("player").jsonPrimitive.int)
        assertEquals("#FF318C", joined.getValue("color").jsonPrimitive.content)
        assertEquals("lobby", phone.expect("game_state").getValue("phase").jsonPrimitive.content)

        val playerJoined = host.expect("player_joined")
        assertEquals(1, playerJoined.getValue("player").jsonPrimitive.int)
        assertEquals("Ada Lovelace", playerJoined.getValue("name").jsonPrimitive.content, "trimmed, max 12 chars")
        assertEquals("#FF318C", playerJoined.getValue("color").jsonPrimitive.content)
    }

    @Test
    fun `unknown room is rejected`() = withServer { client ->
        val phone = client.webSocketSession("/ws/player")
        phone.sendJson("""{"type":"join","room":"ZZZZ","name":"Bob"}""")
        // Codes never contain I or O, so this room can't exist.
        phone.sendJson("""{"type":"join","room":"IOIO","name":"Bob"}""")
        phone.expect("room_not_found")
        phone.expect("room_not_found")
    }

    @Test
    fun `seventh player gets room_full`() = withServer { client ->
        val (host, room) = client.host()
        for (i in 1..MAX_PLAYERS) {
            val (_, joined) = client.phone(room, "P$i")
            assertEquals(i, joined.getValue("player").jsonPrimitive.int)
            assertEquals(SLOT_COLORS[i - 1], joined.getValue("color").jsonPrimitive.content)
            host.expect("player_joined")
        }
        val extra = client.webSocketSession("/ws/player")
        extra.sendJson("""{"type":"join","room":"$room","name":"P7"}""")
        extra.expect("room_full")
    }

    @Test
    fun `input is relayed to the host with the player id and clamped`() = withServer { client ->
        val (host, room) = client.host()
        client.phone(room, "A")
        val (phone2, _) = client.phone(room, "B")
        host.expect("player_joined")
        host.expect("player_joined")

        phone2.sendJson("""{"type":"input","dx":0.5,"dy":-3,"action":true}""")
        val input = host.expect("input")
        assertEquals(2, input.getValue("player").jsonPrimitive.int)
        assertEquals(0.5, input.getValue("dx").jsonPrimitive.double)
        assertEquals(-1.0, input.getValue("dy").jsonPrimitive.double)
        assertEquals(true, input.getValue("action").jsonPrimitive.boolean)
    }

    @Test
    fun `input before join and malformed messages are ignored`() = withServer { client ->
        val (host, room) = client.host()
        val phone = client.webSocketSession("/ws/player")
        phone.sendJson("""{"type":"input","dx":1,"dy":0,"action":false}""")
        phone.sendJson("""not json""")
        phone.sendJson("""{"type":"teleport"}""")
        phone.sendJson("""{"type":"join","room":"$room","name":"Late"}""")
        phone.expect("joined")
        // The first thing the host sees is the join, not the early input.
        host.expect("player_joined")
    }

    @Test
    fun `leaving frees the slot and notifies the host`() = withServer { client ->
        val (host, room) = client.host()
        val (phone1, _) = client.phone(room, "First")
        host.expect("player_joined")
        client.phone(room, "Second")
        host.expect("player_joined")

        phone1.close()
        val left = host.expect("player_left")
        assertEquals(1, left.getValue("player").jsonPrimitive.int)
        assertEquals("First", left.getValue("name").jsonPrimitive.content)

        val (_, rejoined) = client.phone(room, "Third")
        assertEquals(1, rejoined.getValue("player").jsonPrimitive.int, "free slot 1 is reused")
    }

    @Test
    fun `phones are disconnected when the host leaves`() = withServer { client ->
        val (host, room) = client.host()
        val (phone, _) = client.phone(room, "Orphan")
        host.expect("player_joined")

        host.close()
        val reason = withTimeout(TIMEOUT_MS) { phone.closeReason.await() }
        assertEquals("Host left", reason?.message)

        val late = client.webSocketSession("/ws/player")
        late.sendJson("""{"type":"join","room":"$room","name":"Late"}""")
        late.expect("room_not_found")
    }

    @Test
    fun `phases are broadcast and late joiners get the current phase`() = withServer { client ->
        val (host, room) = client.host()
        val (phone, _) = client.phone(room, "Early")
        host.expect("player_joined")

        host.sendJson("""{"type":"start"}""")
        assertEquals("playing", phone.expect("game_state").getValue("phase").jsonPrimitive.content)

        val late = client.webSocketSession("/ws/player")
        late.sendJson("""{"type":"join","room":"$room","name":"Late"}""")
        late.expect("joined")
        assertEquals("playing", late.expect("game_state").getValue("phase").jsonPrimitive.content)

        host.sendJson("""{"type":"lobby"}""")
        assertEquals("lobby", phone.expect("game_state").getValue("phase").jsonPrimitive.content)
        assertEquals("lobby", late.expect("game_state").getValue("phase").jsonPrimitive.content)
    }

    @Test
    fun `player_state and player_event reach only the right phone`() = withServer { client ->
        val (host, room) = client.host()
        val (phone1, _) = client.phone(room, "One")
        val (phone2, _) = client.phone(room, "Two")

        host.sendJson("""{"type":"player_state","player":2,"carried":23,"max":40,"dashReady":false}""")
        host.sendJson("""{"type":"player_event","player":2,"event":"hit"}""")
        host.sendJson("""{"type":"player_state","player":4,"carried":1,"max":40,"dashReady":true}""")
        host.sendJson("""{"type":"start"}""")

        val state = phone2.expect("player_state")
        assertEquals(23, state.getValue("carried").jsonPrimitive.int)
        assertEquals(40, state.getValue("max").jsonPrimitive.int)
        assertEquals(false, state.getValue("dashReady").jsonPrimitive.boolean)
        assertTrue("player" !in state, "phones don't get the player id")
        assertEquals("hit", phone2.expect("player_event").getValue("event").jsonPrimitive.content)
        phone2.expect("game_state")

        // Phone 1 got nothing addressed to phone 2: its next message is the broadcast.
        phone1.expect("game_state")
    }

    @Test
    fun `end sends each phone its own score and award`() = withServer { client ->
        val (host, room) = client.host()
        val (phone1, _) = client.phone(room, "One")
        val (phone2, _) = client.phone(room, "Two")
        val (phone3, _) = client.phone(room, "Three")

        host.sendJson("""{"type":"end","scores":{"1":34,"2":12},"awards":{"1":"MVP Agent","2":"QA Hero"}}""")

        val result1 = phone1.expect("game_state")
        assertEquals("result", result1.getValue("phase").jsonPrimitive.content)
        assertEquals(34, result1.getValue("score").jsonPrimitive.int)
        assertEquals("MVP Agent", result1.getValue("award").jsonPrimitive.content)

        val result2 = phone2.expect("game_state")
        assertEquals(12, result2.getValue("score").jsonPrimitive.int)
        assertEquals("QA Hero", result2.getValue("award").jsonPrimitive.content)

        val result3 = phone3.expect("game_state")
        assertEquals("result", result3.getValue("phase").jsonPrimitive.content)
        assertTrue("score" !in result3 && "award" !in result3, "no score for a phone that had no agent")
    }
}
