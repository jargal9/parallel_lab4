const http = require("http");
const PORT_LB = 3000;
const health = { A: true, B: true };

function checkHealth(port, key) {
    const req = http.get({ port, path: '/', timeout: 1000 }, (res) => {
        health[key] = true;
    }).on("error", () => { health[key] = false; });
}

setInterval(() => {
    checkHealth(8001, 'A');
    checkHealth(8002, 'B');
}, 2000);

const server = http.createServer((req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    const url = new URL(req.url, `http://localhost:${PORT_LB}`);
    
    if (url.pathname === "/route") {
        const clientId = parseInt(url.searchParams.get("clientId"));
        const isEven = clientId % 2 === 0;
        
        let targetPort = isEven ? 8001 : 8002;
        let targetName = isEven ? "Server A" : "Server B";

        // Fault Tolerance
        if (isEven && !health.A && health.B) { targetPort = 8002; targetName = "Server B"; }
        if (!isEven && !health.B && health.A) { targetPort = 8001; targetName = "Server A"; }

        res.end(JSON.stringify({ port: targetPort, assignedServer: targetName, socketUrl: `http://localhost:${targetPort}` }));
    } else {
        res.end(JSON.stringify({ health }));
    }
});

server.listen(PORT_LB, () => console.log("⚖️ Load Balancer on 3000"));