'use strict';
// 引用其他對話：給這個 App 啟動的每個 claude 用的 MCP 工具（stdio，零相依）。
// claude 透過 --mcp-config 啟動它；它只是把呼叫轉給 server.js 的 /api/ref/*（唯讀），內容的整理和搜尋都在伺服器做。
//   read_session    讀另一個對話（清理過：只有使用者和 Claude 說的話，工具呼叫縮成一行）
//   search_sessions 找對話（伺服器端：先同一個資料夾，再比對標題／資料夾名稱，最後才搜使用者的訊息）
const fs = require('fs');
const path = require('path');

const PORT = Number(process.env.CLICTRL_PORT) || 47821;
const SID = process.env.CLICTRL_SID || '';   // the conversation this claude runs in (left out of search results)
const CWD = process.env.CLICTRL_CWD || '';   // its folder (searched first)
const TOKEN_FILE = path.join(__dirname, 'data', 'token.txt');

const TOOLS = [
  {
    name: 'read_session',
    description: '讀取這台電腦上另一個 Claude Code 對話的內容（唯讀）。內容已清理：只有使用者和 Claude 說的話，工具呼叫縮成一行，工具輸出不含在內。'
      + '不給 from/to/last 時，回傳「各輪開頭」目錄加上最後 3 輪全文——結論通常在最後幾輪，請先這樣讀，真的需要再用 from/to 讀特定段落，不要一次讀完整個對話。'
      + '使用者訊息裡附上「引用對話」時，用其中的 session_id 呼叫。',
    inputSchema: {
      type: 'object',
      properties: {
        session_id: { type: 'string', description: '對話的 session_id（完整 UUID，或不會混淆的前 8 碼）' },
        from: { type: 'integer', minimum: 1, description: '從第幾輪開始讀（含）' },
        to: { type: 'integer', minimum: 1, description: '讀到第幾輪（含）' },
        last: { type: 'integer', minimum: 1, description: '只讀最後 N 輪（不附目錄）' },
      },
      required: ['session_id'],
    },
  },
  {
    name: 'search_sessions',
    description: '在這台電腦的 Claude Code 對話裡找符合的對話，回傳最多 5 個候選（標題、資料夾、更新時間、命中的片段），不回傳內容。'
      + '只在使用者提到別的對話、卻沒有用 @ 指定是哪一個時使用。搜尋順序：目前資料夾的對話優先，再比對標題和資料夾名稱，最後搜使用者的訊息。'
      + '候選不只一個又看不出是哪個時，先問使用者，再用 read_session 讀。query 留空＝列出目前資料夾最近的對話。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '關鍵字，用空白分隔（例如功能名稱、資料夾名稱、當時討論的主題）' },
        limit: { type: 'integer', minimum: 1, maximum: 10, description: '最多回傳幾個（預設 5）' },
      },
    },
  },
];

async function call(api, params) {
  let token = '';
  try { token = fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch {}
  const u = new URL(`http://127.0.0.1:${PORT}/api/ref/${api}`);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, String(v));
  let r;
  try { r = await fetch(u, { headers: { 'x-token': token }, signal: AbortSignal.timeout(30000) }); }
  catch (e) { throw new Error('連不到 Claude CLI Controller 的伺服器（' + e.message + '）'); }
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
  return body;
}

async function runTool(name, a) {
  if (name === 'read_session') {
    const r = await call('read', { id: a.session_id, from: a.from, to: a.to, last: a.last });
    return r.text;
  }
  if (name === 'search_sessions') {
    const { results } = await call('search', { q: a.query || '', cwd: CWD, exclude: SID, limit: a.limit });
    if (!results.length) return a.query ? `找不到符合「${a.query}」的對話。可以換個關鍵字，或請使用者用 @ 直接指定。` : '目前資料夾沒有其他對話。';
    return results.map((s, i) => `${i + 1}. ${s.title}\n   session_id：${s.id}｜資料夾：${s.folder}｜更新：${s.updated}${s.running ? '｜執行中' : ''}`
      + (s.snippet ? `\n   片段：…${s.snippet}…` : '')).join('\n');
  }
  throw new Error('沒有這個工具：' + name);
}

// ---------- MCP over stdio: one JSON-RPC message per line ----------
const send = m => process.stdout.write(JSON.stringify(m) + '\n');
async function handle(m) {
  const { id, method, params } = m;
  if (id == null) return; // notifications (initialized, cancelled…)
  try {
    if (method === 'initialize') return send({ jsonrpc: '2.0', id, result: {
      protocolVersion: (params && params.protocolVersion) || '2025-06-18',
      capabilities: { tools: {} },
      serverInfo: { name: 'clictrl-sessions', version: '1.0.0' },
    } });
    if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
    if (method === 'tools/call') {
      try {
        const text = await runTool(params && params.name, (params && params.arguments) || {});
        return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } });
      } catch (e) {
        return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(e.message || e) }], isError: true } });
      }
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: ' + method } });
  } catch (e) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message || e) } });
  }
}
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch { continue; }
    handle(m);
  }
});
process.stdin.on('end', () => process.exit(0));
