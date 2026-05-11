// LOAD BALANCER — port 8000
const http = require('http');
const fs   = require('fs');
const net  = require('net');

let counter = 0;

// Сервер амьд эсэхийг шалгах
function isAlive(port) {
    return new Promise(resolve => {
        const s = net.createConnection(port, '127.0.0.1');
        s.once('connect', () => { s.destroy(); resolve(true); });
        s.once('error',   () => resolve(false));
        s.setTimeout(500, () => { s.destroy(); resolve(false); });
    });
}

const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');

    // /getid — шинэ клиент ID олгоно, load balancing хийнэ
    if (req.url === '/getid') {
        counter++;
        const clientId = counter;
        const preferred = clientId % 2 === 0 ? 8001 : 8002; // тэгш→A, сондгой→B
        const fallback  = preferred === 8001 ? 8002 : 8001;
        const prefName  = preferred === 8001 ? 'A' : 'B';
        const fallName  = fallback  === 8001 ? 'A' : 'B';

        const prefAlive = await isAlive(preferred);
        const targetPort = prefAlive ? preferred : fallback;
        const srv        = prefAlive ? prefName  : fallName;

        if (!prefAlive) {
            console.log(`[Balancer] ⚠ Server ${prefName} унасан → Client ${clientId} → Server ${fallName} (failover)`);
        } else {
            console.log(`[Balancer] Client ${clientId} → Server ${srv} (:${targetPort})`);
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ clientId, targetPort, server: srv }));
        return;
    }

    // /failover?clientId=2 — тухайн клиентийн нөгөө серверийг буцаана
    if (req.url.startsWith('/failover')) {
        const params   = new URL(req.url, 'http://localhost').searchParams;
        const clientId = parseInt(params.get('clientId') || '0');

        // Хоёр серверийн аль нь амьд байгааг шалгана
        const aAlive = await isAlive(8001);
        const bAlive = await isAlive(8002);

        let targetPort = null;
        let srv        = null;

        if (aAlive) { targetPort = 8001; srv = 'A'; }
        else if (bAlive) { targetPort = 8002; srv = 'B'; }

        console.log(`[Balancer] /failover Client ${clientId} → ${srv ? 'Server '+srv+' (:'+targetPort+')' : 'бүх сервер унасан'}`);

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ clientId, targetPort, server: srv, available: !!targetPort }));
        return;
    }

    // / — client.html өгнө
    fs.readFile('client.html', (err, data) => {
        if (err) { res.writeHead(500); res.end('Error'); return; }
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(data);
    });
});

server.listen(8000, () => {
    console.log('[Balancer] → http://localhost:8000');
    console.log('  тэгш  clientId → Server A :8001');
    console.log('  сондгой clientId → Server B :8002');
    console.log('  /failover → амьд сервер рүү шилжүүлнэ');
});