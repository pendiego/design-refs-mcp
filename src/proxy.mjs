import http from 'node:http';
import net from 'node:net';
import { lookup } from 'node:dns/promises';
import { isPrivate } from './extract.mjs';

// Resolve once and connect to that exact address, so DNS rebinding cannot swap in a private one.
async function publicAddress(host) {
  host = host.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.localhost')) throw new Error(`blocked ${host}`);
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  const bad = addrs.find((a) => isPrivate(a.address));
  if (bad) throw new Error(`blocked private address ${bad.address} for ${host}`);
  return addrs[0].address;
}

/**
 * Local forward proxy the browser must use for every request (redirects, iframes, websockets included).
 * HTTPS stays end to end through CONNECT, so sites see the browser's own TLS.
 */
export function startGateProxy() {
  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url);
      const address = await publicAddress(u.hostname);
      const headers = { ...req.headers };
      delete headers['proxy-connection'];
      const up = http.request({ host: address, port: u.port || 80, path: u.pathname + u.search, method: req.method, headers }, (r) => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      });
      up.on('error', () => res.destroy());
      req.pipe(up);
    } catch (e) {
      res.writeHead(403, { 'content-type': 'text/plain', 'x-design-refs-blocked': '1' }).end(e.message);
    }
  });
  server.on('connect', async (req, sock, head) => {
    sock.on('error', () => {});
    try {
      const { hostname, port } = new URL(`http://${req.url}`);
      const address = await publicAddress(hostname);
      const up = net.connect(+port || 443, address, () => {
        sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        up.write(head);
        up.pipe(sock).pipe(up);
      });
      up.on('error', () => sock.destroy());
      sock.on('close', () => up.destroy());
    } catch {
      sock.end('HTTP/1.1 403 Forbidden\r\n\r\n');
    }
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => { server.unref(); resolve({ server, port: server.address().port }); }));
}
