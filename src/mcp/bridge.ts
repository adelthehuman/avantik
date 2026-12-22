// Ponte MCP: o Claude abre este programa e fala com ele pela entrada e saída padrão; ele repassa ao Avantik aberto por um soquete local.
// Roda com o Node de dentro do próprio app (ELECTRON_RUN_AS_NODE). Nada passa pela rede.
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { Answer, INSTRUCTIONS, TOOLS } from './spec';

declare const VERSION: string; // posto pelo build.mjs
function defaultSock() {
  if (process.platform === 'win32') return `\\\\.\\pipe\\avantik-mcp-${os.userInfo().username.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  if (process.platform === 'linux') return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'Avantik', 'mcp.sock');
  return path.join(os.homedir(), 'Library/Application Support/Avantik/mcp.sock');
}
const SOCK = process.env.AVANTIK_SOCKET || defaultSock();
const CLOSED = 'Avantik is not reachable. Ask the person to open Avantik and turn on File > Claude Connection, then try again.';
const server = new Server({ name: 'avantik', title: 'Avantik', version: VERSION }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });

let sock: net.Socket | null = null, link: Promise<net.Socket> | null = null, n = 0; const wait = new Map<number, (a: Answer) => void>();
const hello = (s: net.Socket) => s.write(JSON.stringify({ hello: server.getClientVersion()?.title || server.getClientVersion()?.name || 'MCP client' }) + '\n');
function connect(): Promise<net.Socket> {
  if (sock) return Promise.resolve(sock);
  return link ||= new Promise<net.Socket>((res, rej) => {
    const s = net.connect(SOCK); let buf = ''; s.setEncoding('utf8');
    s.on('connect', () => { sock = s; link = null; hello(s); res(s) });
    s.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); wait.get(m.id)?.(m.answer); wait.delete(m.id) } });
    s.on('error', e => { link = null; rej(e) }); // o 'close' vem em seguida e solta quem espera
    s.on('close', () => { if (sock === s) sock = null; for (const f of wait.values()) f({ text: 'Avantik closed before it answered. The change may or may not have been made: check with list_clips.', error: true }); wait.clear() });
  });
}
server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS as any }));
server.setRequestHandler(CallToolRequestSchema, async req => {
  let a: Answer;
  try { const s = await connect(), id = ++n; a = await new Promise<Answer>(r => { wait.set(id, r); s.write(JSON.stringify({ id, tool: req.params.name, args: req.params.arguments || {} }) + '\n') }) } catch { a = { text: CLOSED, error: true } } // sem conexão: é a única falha possível aqui
  return { content: [...(a.images || []).map(i => ({ type: 'image' as const, ...i })), { type: 'text' as const, text: a.text }], isError: !!a.error };
});
// fica ligada mesmo sem pedidos, para o Avantik mostrar que o Claude está conectado
server.oninitialized = () => { const keep = () => { if (!sock) connect().catch(() => { /* fechado ou desligado: tenta de novo daqui a pouco */ }) }; keep(); setInterval(keep, 3000) };
server.onclose = () => process.exit(0); process.stdin.on('end', () => process.exit(0));
server.connect(new StdioServerTransport());
