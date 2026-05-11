// server.js master node
const http = require('http');
const fs = require('fs');

const server = http.createServer((req, res) => {
    fs.readFile('client.html', (err, data) => {
        if (err) {
            res.writeHead(500, {'Content-Type': 'text/plain'});
            res.end('Error');
            return;
        }
        res.writeHead(200, {'Content-Type': 'text/html'});
        res.end(data);
    });
});

const io = require('socket.io')(server);

io.on('connection', (socket) => {
    console.log('Node connected');
    socket.on('send', (data) => {
        io.emit('push', data);
    });
    socket.on('disconnect', () => {
        console.log('Node disconnected');
    });
});

server.listen(8081, () => {
    console.log('http://localhost:8081');
});