var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json",
      ...corsHeaders
    }
  });
}
__name(json, "json");
function randomToken(bytes = 32) {
  const data = new Uint8Array(bytes);
  crypto.getRandomValues(data);
  return Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
}
__name(randomToken, "randomToken");
function roomId() {
  return randomToken(12);
}
__name(roomId, "roomId");
function roomStub(env, id) {
  return env.ROOMS.get(env.ROOMS.idFromName(id));
}
__name(roomStub, "roomStub");
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }
    try {
      if (url.pathname === "/api/session" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const sessionToken = randomToken();
        return json({
          sessionToken,
          name: String(body.name || "Participant").slice(0, 32)
        });
      }
      if (url.pathname === "/api/rooms/main/join" && request.method === "POST") {
        const body = await request.json();
        const sessionToken = body.sessionToken;
        if (!sessionToken) return json({ error: "Session required" }, 401);
        const stub = roomStub(env, "main");
        const result = await stub.fetch("https://room.internal/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomId: "main",
            sessionToken,
            name: body.name || "Participant",
            roomType: "main"
          })
        });
        const data = await result.json();
        if (!result.ok) return json(data, result.status);
        return json({
          ...data,
          websocketUrl: url.origin.replace(/^http/, "ws") + "/ws/main?sessionToken=" + encodeURIComponent(sessionToken)
        });
      }
      if (url.pathname === "/api/rooms/create" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        const type = body.type === "private" ? "private" : "open";
        const id = roomId();
        const accessToken = randomToken();
        const stub = roomStub(env, id);
        const result = await stub.fetch("https://room.internal/init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            roomId: id,
            roomType: type,
            accessToken
          })
        });
        if (!result.ok) return json({ error: "Could not create room" }, 500);
        return json({
          roomId: id,
          roomName: id,
          roomType: type,
          accessToken,
          invitation: type === "private" ? id + "." + accessToken : null
        });
      }
      if (url.pathname === "/api/rooms/join" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.roomId || !body.sessionToken) {
          return json({ error: "Room ID and session required" }, 400);
        }
        const stub = roomStub(env, body.roomId);
        const result = await stub.fetch("https://room.internal/join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            sessionToken: body.sessionToken,
            accessToken: body.accessToken,
            name: body.name || "Participant"
          })
        });
        const data = await result.json();
        if (!result.ok) return json(data, result.status);
        return json({
          ...data,
          websocketUrl: url.origin.replace(/^http/, "ws") + "/ws/" + encodeURIComponent(body.roomId) + "?sessionToken=" + encodeURIComponent(body.sessionToken)
        });
      }
      if (url.pathname.startsWith("/ws/")) {
        if (request.headers.get("Upgrade") !== "websocket") {
          return json({ error: "WebSocket upgrade required" }, 426);
        }
        const id = decodeURIComponent(url.pathname.slice(4));
        if (!id) return json({ error: "Room ID required" }, 400);
        const wsUrl = new URL(request.url);
        wsUrl.pathname = "/ws";
        return roomStub(env, id).fetch(new Request(wsUrl, request));
      }
      if (url.pathname === "/api/rooms/leave" && request.method === "POST") {
        const body = await request.json().catch(() => ({}));
        if (!body.roomId || !body.sessionToken) return json({ error: "Room ID and session required" }, 400);
        const stub = roomStub(env, body.roomId);
        const result = await stub.fetch("https://room.internal/leave", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionToken: body.sessionToken })
        });
        return json(await result.json(), result.status);
      }
      if (url.pathname === "/api/messages/send" && request.method === "POST") {
        return json({ error: "Send messages through the room WebSocket" }, 400);
      }
      if (url.pathname === "/api/voice/session") {
        return json({ error: "SFU integration has not been configured yet" }, 501);
      }
      if (url.pathname.startsWith("/api/transfers/")) {
        return json({ error: "Temporary file relay is not implemented yet" }, 501);
      }
      return json({ error: "Not found" }, 404);
    } catch (error) {
      return json({
        error: error.message || "Internal server error"
      }, 500);
    }
  }
};
var RoomHub = class {
  static {
    __name(this, "RoomHub");
  }
  constructor(state, env) {
    this.state = state;
    this.env = env;
  }
  async getRoom() {
    var room = await this.state.storage.get("room");
    if (room) return room;
    var initialized = await this.state.storage.get("initialized");
    if (!initialized) return null;
    room = { initialized:true, roomId:await this.state.storage.get("roomId"), roomType:await this.state.storage.get("roomType"), accessToken:await this.state.storage.get("accessToken") };
    await this.state.storage.put("room", room);
    return room;
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/init" && request.method === "POST") {
      const body = await request.json();
      if (await this.state.storage.get("initialized")) {
        return json({ error: "Room already exists" }, 409);
      }
      await this.state.storage.put({
        initialized: true,
        roomId: body.roomId,
        roomType: body.roomType,
        accessToken: body.accessToken || null
      });
      return json({ ok: true });
    }
    if (url.pathname === "/join" && request.method === "POST") {
      const body = await request.json();
      let room = await this.getRoom();
      if (!room && body.roomId === "main" && body.roomType === "main") {
        room = { initialized:true, roomId:"main", roomType:"main", accessToken:null };
        await this.state.storage.put("room", room);
      }
      if (!room) return json({ error: "Room does not exist" }, 404);
      if (room.roomType === "private" && body.accessToken !== room.accessToken) {
        return json({ error: "Invalid private room invitation" }, 403);
      }
      if (!body.sessionToken) {
        return json({ error: "Session required" }, 401);
      }
      const name = String(body.name || "Participant").slice(0, 32);
      await this.state.storage.put(
        "session:" + body.sessionToken,
        { name, joinedAt: Date.now() }
      );
      return json({
        roomId: room.roomId,
        roomName: room.roomId === "main" ? "Main Room" : room.roomId,
        roomType: room.roomType,
        accessToken: body.accessToken || null
      });
    }
    if (url.pathname === "/leave" && request.method === "POST") {
      const body = await request.json().catch(() => ({}));
      if (!body.sessionToken) return json({ error: "Session required" }, 401);
      await this.state.storage.delete("session:" + body.sessionToken);
      const socket = this.state.getWebSockets().find((s) => {
        const data = s.deserializeAttachment();
        return data && data.sessionToken === body.sessionToken;
      });
      if (socket) { try { socket.close(1000, "left room"); } catch (_) {} }
      this.broadcast({ type: "participant-left", participants: this.participants() });
      return json({ ok: true });
    }
    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") {
        return json({ error: "WebSocket required" }, 426);
      }
      const sessionToken = url.searchParams.get("sessionToken");
      if (!sessionToken) return json({ error: "Session required" }, 401);
      const member = await this.state.storage.get("session:" + sessionToken);
      if (!member) return json({ error: "Room access required" }, 403);
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.state.acceptWebSocket(server);
      server.serializeAttachment({
        sessionToken,
        name: member.name
      });
      server.send(JSON.stringify({
        type: "room-state",
        participants: this.participants()
      }));
      this.broadcast({
        type: "participant-joined",
        participants: this.participants()
      }, server);
      server.addEventListener("message", async (event) => {
        try {
          const message = JSON.parse(event.data);
          const attachment = server.deserializeAttachment();
          if (!attachment) return;
          if (message.type === "public-message") {
            if (!message.payload || typeof message.payload !== "object") return;
            const payload = {
              ...message.payload,
              from: attachment.sessionToken,
              senderName: attachment.name
            };
            this.broadcast({
              type: "public-message",
              payload
            });
          }
        } catch (_) {
          server.send(JSON.stringify({
            type: "error",
            error: "Invalid message"
          }));
        }
      });
      const close = /* @__PURE__ */ __name(() => {
        this.broadcast({
          type: "participant-left",
          participants: this.participants(server)
        }, server);
      }, "close");
      server.addEventListener("close", close);
      server.addEventListener("error", close);
      return new Response(null, {
        status: 101,
        webSocket: client
      });
    }
    return json({ error: "Unknown room operation" }, 404);
  }
  async webSocketMessage(socket, message) {
    try {
      var decoded = typeof message === "string" ? message : new TextDecoder().decode(message);
      var data = JSON.parse(decoded), attachment = socket.deserializeAttachment();
      if (data.type === "public-message" && data.payload && attachment) {
        this.broadcast({ type:"public-message", payload:{...data.payload, from:attachment.sessionToken, senderName:attachment.name} });
      }
    } catch (_) {}
  }
  async webSocketClose(socket) { await this.handleSocketDisconnect(socket); }
  async webSocketError(socket) { await this.handleSocketDisconnect(socket); }
  async handleSocketDisconnect(socket) {
    var a=socket.deserializeAttachment(); if(!a||!a.sessionToken)return;
    var others=this.state.getWebSockets().some(s=>s!==socket&&s.deserializeAttachment()?.sessionToken===a.sessionToken);
    if(others)return;
    await this.state.storage.delete("session:"+a.sessionToken);
    this.broadcast({type:"participant-left",participants:this.participants()});
  }
  participants(exclude) {
    return this.state.getWebSockets().filter((socket) => socket !== exclude).map((socket) => {
      const data = socket.deserializeAttachment();
      return {
        id: data.sessionToken,
        name: data.name
      };
    });
  }
  broadcast(message, exclude) {
    const encoded = JSON.stringify(message);
    for (const socket of this.state.getWebSockets()) {
      if (socket === exclude) continue;
      try {
        socket.send(encoded);
      } catch (_) {
      }
    }
  }
};
export {
  RoomHub,
  worker_default as default
};
//# sourceMappingURL=worker.js.map
