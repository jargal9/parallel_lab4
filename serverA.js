// ============================================================
// SERVER A — port 8001  (тэгш clientId: 2, 4, 6 ...)
// ============================================================
const http = require('http');
const fs   = require('fs');
const { Server }  = require('socket.io');
const { io: ioc } = require('socket.io-client');

const PORT = 8001;

const httpServer = http.createServer((req, res) => {
    fs.readFile('client.html', (err, data) => {
        if (err) { res.writeHead(500); res.end('Error'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(data);
    });
});

const io = new Server(httpServer, { cors: { origin: '*' } });

// Клиентүүдийн жагсаалт
const clients = new Map(); // socketId -> clientId

// ── Server B рүү холболт ──────────────────────────────────
// "peer=true" query дамжуулж, энэ нь сервер хоорондын холболт
// гэдгийг B серверт мэдэгдэнэ → clients жагсаалтад ордоггүй
let peerConnected = false;

const peer = ioc('http://localhost:8002', {
    query: { peer: 'true', from: 'A' },   // ← чухал: peer флаг
    reconnection: true,
    reconnectionDelay: 2000,
    reconnectionAttempts: Infinity,
});

peer.on('connect', () => {
    peerConnected = true;
    console.log('[Server A] ✓ Server B-тэй peer холболт тогтлоо');
});

peer.on('disconnect', () => {
    peerConnected = false;
    console.log('[Server A] ✗ Server B-тэй холболт тасарлаа');
});

peer.on('connect_error', (e) => {
    console.log('[Server A] Server B хүлээж байна...', e.message);
});

// B-ээс relay ирвэл A-ийн бүх клиентэд дамжуулна
peer.on('relay', (msg) => {
    console.log(`[Server A] ← B-ээс relay: "${msg}"`);
    io.emit('message', msg);
});

// ── Клиент холболт ───────────────────────────────────────
io.on('connection', (socket) => {

    // Peer холболт бол клиент жагсаалтад нэмэхгүй
    if (socket.handshake.query.peer === 'true') {
        console.log('[Server A] Server B peer горимоор холбогдлоо');

        // B-ээс relay хүлээн авна
        socket.on('relay', (msg) => {
            console.log(`[Server A] ← B relay (socket горим): "${msg}"`);
            io.emit('message', msg);
        });
        return;
    }

    // ── Энгийн клиент ──
    const clientId = parseInt(socket.handshake.query.clientId);

    if (isNaN(clientId)) {
        socket.disconnect();
        return;
    }

    clients.set(socket.id, clientId);
    console.log(`[Server A] Client ${clientId} холбогдлоо | [${[...clients.values()]}]`);

    socket.emit('assigned', { clientId, server: 'A', port: PORT });
    io.emit('message', `[System] Client ${clientId} → Server A холбогдлоо`);

    socket.on('message', (text) => {
        const msg = `Client ${clientId} [Server A]: ${text}`;
        console.log(`[Server A] ← "${msg}"`);

        // 1) A-ийн бүх клиентэд
        io.emit('message', msg);

        // 2) Server B рүү relay → B-ийн клиентүүдэд хүрнэ
        if (peerConnected) {
            peer.emit('relay', msg);
            console.log(`[Server A] → B рүү relay илгээлээ`);
        } else {
            console.log('[Server A] ⚠ B холбоогүй — relay алдагдлаа');
        }
    });

    socket.on('disconnect', () => {
        clients.delete(socket.id);
        console.log(`[Server A] Client ${clientId} салав`);
        io.emit('message', `[System] Client ${clientId} Server A-с салав`);
    });
});

httpServer.listen(PORT, () => {
    console.log(`[Server A] ажиллаж байна → http://localhost:${PORT}`);
});