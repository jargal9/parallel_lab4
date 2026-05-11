// ============================================================
// SERVER B — port 8002  (сондгой clientId: 1, 3, 5 ...)
// ============================================================
const http = require('http');
const fs   = require('fs');
const { Server }  = require('socket.io');
const { io: ioc } = require('socket.io-client');

const PORT = 8002;

const httpServer = http.createServer((req, res) => {
    fs.readFile('client.html', (err, data) => {
        if (err) { res.writeHead(500); res.end('Error'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(data);
    });
});

const io = new Server(httpServer, { cors: { origin: '*' } });

const clients = new Map();

// ── Server A рүү холболт ─────────────────────────────────
let peerConnected = false;

const peer = ioc('http://localhost:8001', {
    query: { peer: 'true', from: 'B' },   // ← peer флаг
    reconnection: true,
    reconnectionDelay: 2000,
    reconnectionAttempts: Infinity,
});

peer.on('connect', () => {
    peerConnected = true;
    console.log('[Server B] ✓ Server A-тэй peer холболт тогтлоо');
});

peer.on('disconnect', () => {
    peerConnected = false;
    console.log('[Server B] ✗ Server A-тэй холболт тасарлаа');
});

peer.on('connect_error', (e) => {
    console.log('[Server B] Server A хүлээж байна...', e.message);
});

// A-ээс relay ирвэл B-ийн бүх клиентэд дамжуулна
peer.on('relay', (msg) => {
    console.log(`[Server B] ← A-ээс relay: "${msg}"`);
    io.emit('message', msg);
});

// ── Клиент холболт ───────────────────────────────────────
io.on('connection', (socket) => {

    // Peer холболт бол клиент жагсаалтад нэмэхгүй
    if (socket.handshake.query.peer === 'true') {
        console.log('[Server B] Server A peer горимоор холбогдлоо');

        socket.on('relay', (msg) => {
            console.log(`[Server B] ← A relay (socket горим): "${msg}"`);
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
    console.log(`[Server B] Client ${clientId} холбогдлоо | [${[...clients.values()]}]`);

    socket.emit('assigned', { clientId, server: 'B', port: PORT });
    io.emit('message', `[System] Client ${clientId} → Server B холбогдлоо`);

    socket.on('message', (text) => {
        const msg = `Client ${clientId} [Server B]: ${text}`;
        console.log(`[Server B] ← "${msg}"`);

        // 1) B-ийн бүх клиентэд
        io.emit('message', msg);

        // 2) Server A рүү relay → A-ийн клиентүүдэд хүрнэ
        if (peerConnected) {
            peer.emit('relay', msg);
            console.log(`[Server B] → A рүү relay илгээлээ`);
        } else {
            // Fault tolerance: A унасан ч B клиентүүд хоорондоо харилцана
            console.log('[Server B] ⚠ A унасан — зөвхөн B клиентүүдэд хүргэлээ (fault tolerance)');
        }
    });

    socket.on('disconnect', () => {
        clients.delete(socket.id);
        console.log(`[Server B] Client ${clientId} салав`);
        io.emit('message', `[System] Client ${clientId} Server B-с салав`);
    });
});

httpServer.listen(PORT, () => {
    console.log(`[Server B] ажиллаж байна → http://localhost:${PORT}`);
});