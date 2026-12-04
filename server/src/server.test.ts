import { AddressInfo } from "net"
import { io as ioClient, Socket as ClientSocket } from "socket.io-client"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { io, server } from "./server"
import { SocketEvent } from "./types/socket"
import { USER_CONNECTION_STATUS, User } from "./types/user"

let url: string
const clients: ClientSocket[] = []
let roomCounter = 0

// Each test gets fresh room IDs, since the server keeps users in module-level state
const newRoom = () => `room-${++roomCounter}-${Date.now()}`

beforeAll(async () => {
	// The server logs "User not found" when sockets that never joined disconnect
	vi.spyOn(console, "error").mockImplementation(() => {})
	await new Promise<void>((resolve) => server.listen(0, resolve))
	const { port } = server.address() as AddressInfo
	url = `http://localhost:${port}`
})

afterEach(async () => {
	await Promise.all(clients.map((c) => disconnect(c)))
	clients.length = 0
})

afterAll(async () => {
	await new Promise<void>((resolve) => io.close(() => resolve()))
	vi.restoreAllMocks()
})

function connect(): Promise<ClientSocket> {
	return new Promise((resolve, reject) => {
		const client = ioClient(url, {
			transports: ["websocket"],
			forceNew: true,
			reconnection: false,
		})
		clients.push(client)
		client.once("connect", () => resolve(client))
		client.once("connect_error", reject)
	})
}

function disconnect(client: ClientSocket): Promise<void> {
	if (!client.connected) return Promise.resolve()
	return new Promise((resolve) => {
		client.once("disconnect", () => resolve())
		client.disconnect()
	})
}

function waitFor<T = any>(
	client: ClientSocket,
	event: string,
	timeoutMs = 1000
): Promise<T> {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(
			() => reject(new Error(`Timed out waiting for "${event}"`)),
			timeoutMs
		)
		client.once(event, (data: T) => {
			clearTimeout(timer)
			resolve(data)
		})
	})
}

// Resolves true if the event arrives within the window, false otherwise
function receivedWithin(
	client: ClientSocket,
	event: string,
	ms = 150
): Promise<boolean> {
	return new Promise((resolve) => {
		const handler = () => {
			clearTimeout(timer)
			resolve(true)
		}
		const timer = setTimeout(() => {
			client.off(event, handler)
			resolve(false)
		}, ms)
		client.once(event, handler)
	})
}

async function join(roomId: string, username: string) {
	const client = await connect()
	const accepted = waitFor<{ user: User; users: User[] }>(
		client,
		SocketEvent.JOIN_ACCEPTED
	)
	client.emit(SocketEvent.JOIN_REQUEST, { roomId, username })
	const { user, users } = await accepted
	return { client, user, users }
}

describe("HTTP", () => {
	it("serves the index page on GET /", async () => {
		const res = await fetch(`${url}/`)
		expect(res.status).toBe(200)
		expect(res.headers.get("content-type")).toContain("text/html")
	})
})

describe("joining a room", () => {
	it("accepts a new user with default state and the room's user list", async () => {
		const roomId = newRoom()
		const { client, user, users } = await join(roomId, "alice")

		expect(user).toEqual({
			username: "alice",
			roomId,
			status: USER_CONNECTION_STATUS.ONLINE,
			cursorPosition: 0,
			typing: false,
			socketId: client.id,
			currentFile: null,
		})
		expect(users).toEqual([user])
	})

	it("notifies existing members and returns everyone in the room", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")

		const joined = waitFor<{ user: User }>(
			alice.client,
			SocketEvent.USER_JOINED
		)
		const bob = await join(roomId, "bob")

		expect((await joined).user.username).toBe("bob")
		expect(bob.users.map((u) => u.username).sort()).toEqual([
			"alice",
			"bob",
		])
	})

	it("rejects a username that already exists in the room", async () => {
		const roomId = newRoom()
		await join(roomId, "alice")

		const dup = await connect()
		const exists = waitFor(dup, SocketEvent.USERNAME_EXISTS)
		const accepted = receivedWithin(dup, SocketEvent.JOIN_ACCEPTED)
		dup.emit(SocketEvent.JOIN_REQUEST, { roomId, username: "alice" })

		await exists
		expect(await accepted).toBe(false)
	})

	it("allows the same username in a different room", async () => {
		await join(newRoom(), "alice")
		const { user } = await join(newRoom(), "alice")
		expect(user.username).toBe("alice")
	})
})

describe("room isolation", () => {
	it("delivers room events only to other members of the same room", async () => {
		const roomA = newRoom()
		const alice = await join(roomA, "alice")
		const bob = await join(roomA, "bob")
		const carol = await join(newRoom(), "carol")

		const bobGets = waitFor(bob.client, SocketEvent.FILE_UPDATED)
		const aliceGets = receivedWithin(alice.client, SocketEvent.FILE_UPDATED)
		const carolGets = receivedWithin(carol.client, SocketEvent.FILE_UPDATED)

		alice.client.emit(SocketEvent.FILE_UPDATED, {
			fileId: "f1",
			newContent: "hello",
		})

		expect(await bobGets).toEqual({ fileId: "f1", newContent: "hello" })
		expect(await aliceGets).toBe(false) // sender does not get its own event
		expect(await carolGets).toBe(false) // other rooms are not affected
	})

	it("ignores room events from a socket that never joined", async () => {
		const member = await join(newRoom(), "alice")
		const stranger = await connect()

		const memberGets = receivedWithin(member.client, SocketEvent.FILE_UPDATED)
		stranger.emit(SocketEvent.FILE_UPDATED, { fileId: "x", newContent: "y" })

		expect(await memberGets).toBe(false)
	})
})

describe("relayed file, directory and drawing events", () => {
	const cases: [SocketEvent, Record<string, unknown>][] = [
		[
			SocketEvent.FILE_CREATED,
			{ parentDirId: "root", newFile: { id: "f1", name: "a.js", type: "file" } },
		],
		[SocketEvent.FILE_UPDATED, { fileId: "f1", newContent: "x = 1" }],
		[SocketEvent.FILE_RENAMED, { fileId: "f1", newName: "b.js" }],
		[SocketEvent.FILE_DELETED, { fileId: "f1" }],
		[
			SocketEvent.DIRECTORY_CREATED,
			{
				parentDirId: "root",
				newDirectory: { id: "d1", name: "src", type: "directory", children: [] },
			},
		],
		[SocketEvent.DIRECTORY_UPDATED, { dirId: "d1", children: [] }],
		[SocketEvent.DIRECTORY_RENAMED, { dirId: "d1", newName: "lib" }],
		[SocketEvent.DIRECTORY_DELETED, { dirId: "d1" }],
		[SocketEvent.DRAWING_UPDATE, { snapshot: { shapes: [1, 2, 3] } }],
	]

	it.each(cases)("%s reaches other members unchanged", async (event, payload) => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")

		const received = waitFor(bob.client, event)
		alice.client.emit(event, payload)

		expect(await received).toEqual(payload)
	})
})

describe("chat", () => {
	it("relays SEND_MESSAGE to the room as RECEIVE_MESSAGE", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")

		const message = {
			id: "m1",
			message: "hi",
			username: "alice",
			timestamp: new Date().toISOString(),
		}
		const received = waitFor(bob.client, SocketEvent.RECEIVE_MESSAGE)
		alice.client.emit(SocketEvent.SEND_MESSAGE, { message })

		expect(await received).toEqual({ message })
	})
})

describe("typing and cursors", () => {
	it("TYPING_START broadcasts the user as typing with cursor and selection", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")

		const received = waitFor<{ user: User }>(
			bob.client,
			SocketEvent.TYPING_START
		)
		alice.client.emit(SocketEvent.TYPING_START, {
			cursorPosition: 42,
			selectionStart: 40,
			selectionEnd: 45,
		})

		const { user } = await received
		expect(user).toMatchObject({
			username: "alice",
			typing: true,
			cursorPosition: 42,
			selectionStart: 40,
			selectionEnd: 45,
		})
	})

	it("TYPING_PAUSE broadcasts the user as no longer typing", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")

		const started = waitFor(bob.client, SocketEvent.TYPING_START)
		alice.client.emit(SocketEvent.TYPING_START, { cursorPosition: 1 })
		await started

		const paused = waitFor<{ user: User }>(
			bob.client,
			SocketEvent.TYPING_PAUSE
		)
		alice.client.emit(SocketEvent.TYPING_PAUSE)

		const { user } = await paused
		expect(user).toMatchObject({
			username: "alice",
			typing: false,
			cursorPosition: 1,
		})
	})

	it("CURSOR_MOVE updates position without changing the typing state", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")

		const received = waitFor<{ user: User }>(
			bob.client,
			SocketEvent.CURSOR_MOVE
		)
		alice.client.emit(SocketEvent.CURSOR_MOVE, {
			cursorPosition: 7,
			selectionStart: 7,
			selectionEnd: 7,
		})

		const { user } = await received
		expect(user).toMatchObject({
			username: "alice",
			typing: false,
			cursorPosition: 7,
			selectionStart: 7,
			selectionEnd: 7,
		})
	})
})

describe("user status", () => {
	it("broadcasts USER_OFFLINE and USER_ONLINE with the socket ID", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")
		const socketId = alice.client.id

		const offline = waitFor(bob.client, SocketEvent.USER_OFFLINE)
		alice.client.emit(SocketEvent.USER_OFFLINE, { socketId })
		expect(await offline).toEqual({ socketId })

		const online = waitFor(bob.client, SocketEvent.USER_ONLINE)
		alice.client.emit(SocketEvent.USER_ONLINE, { socketId })
		expect(await online).toEqual({ socketId })
	})

	it("reports the offline status to users who join later", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")

		const offline = waitFor(bob.client, SocketEvent.USER_OFFLINE)
		alice.client.emit(SocketEvent.USER_OFFLINE, {
			socketId: alice.client.id,
		})
		await offline

		const { users } = await join(roomId, "carol")
		const aliceState = users.find((u) => u.username === "alice")
		expect(aliceState?.status).toBe(USER_CONNECTION_STATUS.OFFLINE)
	})
})

describe("disconnecting", () => {
	it("notifies the room and frees the username", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")

		const left = waitFor<{ user: User }>(
			alice.client,
			SocketEvent.USER_DISCONNECTED
		)
		await disconnect(bob.client)
		expect((await left).user.username).toBe("bob")

		const rejoined = await join(roomId, "bob")
		expect(rejoined.users.map((u) => u.username).sort()).toEqual([
			"alice",
			"bob",
		])
	})
})

describe("targeted sync", () => {
	it("SYNC_FILE_STRUCTURE is sent only to the requested socket", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")
		const carol = await join(roomId, "carol")

		const payload = {
			fileStructure: { id: "root", name: "root", type: "directory", children: [] },
			openFiles: [],
			activeFile: null,
		}
		const bobGets = waitFor(bob.client, SocketEvent.SYNC_FILE_STRUCTURE)
		const carolGets = receivedWithin(
			carol.client,
			SocketEvent.SYNC_FILE_STRUCTURE
		)
		alice.client.emit(SocketEvent.SYNC_FILE_STRUCTURE, {
			...payload,
			socketId: bob.client.id,
		})

		expect(await bobGets).toEqual(payload)
		expect(await carolGets).toBe(false)
	})

	it("REQUEST_DRAWING asks the room, and SYNC_DRAWING replies only to the requester", async () => {
		const roomId = newRoom()
		const alice = await join(roomId, "alice")
		const bob = await join(roomId, "bob")
		const carol = await join(roomId, "carol")

		const request = waitFor<{ socketId: string }>(
			alice.client,
			SocketEvent.REQUEST_DRAWING
		)
		bob.client.emit(SocketEvent.REQUEST_DRAWING)
		const { socketId } = await request
		expect(socketId).toBe(bob.client.id)

		const drawingData = { shapes: ["circle"] }
		const bobGets = waitFor(bob.client, SocketEvent.SYNC_DRAWING)
		const carolGets = receivedWithin(carol.client, SocketEvent.SYNC_DRAWING)
		alice.client.emit(SocketEvent.SYNC_DRAWING, { drawingData, socketId })

		expect(await bobGets).toEqual({ drawingData })
		expect(await carolGets).toBe(false)
	})
})
