'use strict';
// Optional local adapters. This entry point does not run when opening the editor.
const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');
const { call, tools, table, apiVersion } = require('./interfaces.cjs');
const MAX = 65536;
const protocolVersion = '2025-11-25';
const publicError = (e) => (e instanceof RangeError ? e.message : '运行失败，未返回部分结果');
function server(secret) {
  if (!secret || !/^[-a-zA-Z0-9_.~]{32,256}$/.test(secret))
    throw new Error('需要设置 WL_TOKEN（32 至 256 位随机令牌）');
  const expected = Buffer.from('Bearer ' + secret);
  return http.createServer({ requestTimeout: 10000, headersTimeout: 8000 }, async (req, res) => {
    const send = (status, data) => {
      res.writeHead(status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(JSON.stringify(data));
    };
    const fail = (code, error) => send(code, { error });
    if (
      req.headers.host !== '127.0.0.1:' + req.socket.localPort ||
      req.headers.origin !== undefined
    )
      return fail(403, '仅接受本机非浏览器调用');
    const auth = Buffer.from(req.headers.authorization || '');
    if (auth.length !== expected.length || !timingSafeEqual(auth, expected))
      return fail(401, '令牌无效');
    const route = table.find((x) => x[1] === req.method && x[2] === req.url);
    if (!route) return fail(404, '无此路由');
    let args = {};
    if (req.method === 'POST') {
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json')
        return fail(415, '需要 application/json');
      let length = 0;
      const chunks = [];
      try {
        for await (const chunk of req) {
          length += chunk.length;
          if (length > MAX) return fail(413, '请求超过 64 KiB');
          chunks.push(chunk);
        }
        args = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return fail(400, 'JSON 格式错误');
      }
    }
    try {
      send(200, call(route[0], args));
    } catch (e) {
      fail(e instanceof RangeError ? 422 : 500, publicError(e));
    }
  });
}
function session() {
  let phase = 'new';
  return (msg) => {
    const id = msg?.id ?? null;
    const ok = (result) => ({ jsonrpc: '2.0', id, result });
    const fault = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
    if (
      msg?.jsonrpc !== '2.0' ||
      typeof msg.method !== 'string' ||
      (Object.hasOwn(msg, 'id') && typeof id !== 'string' && !Number.isInteger(id))
    )
      return fault(-32600, 'Invalid Request');
    const p = msg.params || {};
    if (!Object.hasOwn(msg, 'id')) {
      if (msg.method === 'notifications/initialized' && phase === 'offered') phase = 'ready';
      return;
    }
    if (msg.method === 'ping') return ok({});
    if (msg.method === 'initialize' && phase === 'new') {
      if (typeof p.protocolVersion !== 'string' || !p.capabilities || !p.clientInfo)
        return fault(-32602, 'Invalid initialization');
      phase = 'offered';
      return ok({
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'world-lab-design', version: apiVersion },
      });
    }
    if (phase !== 'ready') return fault(-32002, 'Initialize first');
    if (msg.method === 'tools/list') return ok({ tools });
    if (msg.method !== 'tools/call') return fault(-32601, 'Method not found');
    if (!tools.some((t) => t.name === p.name)) return fault(-32602, 'Unknown tool');
    try {
      const data = call(p.name, p.arguments === undefined ? {} : p.arguments);
      return ok({
        content: [{ type: 'text', text: JSON.stringify(data) }],
        structuredContent: data,
        isError: false,
      });
    } catch (e) {
      return ok({ isError: true, content: [{ type: 'text', text: publicError(e) }] });
    }
  };
}
function stdio() {
  const handle = session();
  const write = (data) => process.stdout.write(JSON.stringify(data) + '\n');
  const error = (code, message) => write({ jsonrpc: '2.0', id: null, error: { code, message } });
  let line = '',
    over = false;
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    const parts = chunk.split('\n');
    for (let i = 0; i < parts.length; i++) {
      if (!over) line += parts[i];
      if (Buffer.byteLength(line) > MAX) {
        over = true;
        line = '';
      }
      if (i === parts.length - 1) break;
      if (over) error(-32600, 'Request too large');
      else if (line.trim()) {
        try {
          const msg = handle(JSON.parse(line));
          if (msg) write(msg);
        } catch {
          error(-32700, 'Parse error');
        }
      }
      line = '';
      over = false;
    }
  });
}
if (require.main === module) {
  const mode = process.argv[2];
  if (mode === '--stdio') stdio();
  else if (mode === '--http')
    server(process.env.WL_TOKEN).listen(8787, '127.0.0.1', () =>
      console.error('World Lab http://127.0.0.1:8787'),
    );
  else {
    console.error('node design/bridge.cjs --stdio | --http');
    process.exitCode = 2;
  }
}
module.exports = { server, session, protocolVersion };
