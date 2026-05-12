import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { agents, findAgent } from './lib/agents.js';
import {
  addMessage,
  appendActivity,
  listActivity,
  listMessages,
  listMissions,
  saveMessages,
  saveMissions,
  writeJson
} from './lib/store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');
const host = '127.0.0.1';
const port = Number(process.env.PORT || 4100);

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store'
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 128_000) {
        reject(new Error('request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(new Error('invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function run(command, args, timeoutMs = 20_000) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ ok: false, code: 1, stdout, stderr, error: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        ok: code === 0,
        code,
        stdout: stdout.slice(-20_000),
        stderr: stderr.slice(-20_000)
      });
    });
  });
}

function stripAnsi(value) {
  return value
    .replace(/\x1B\[[0-9;]*[a-zA-Z]/g, '')
    .replace(/\x1B[@-Z\\-_]/g, '');
}

function publicAgent(agent) {
  return {
    id: agent.id,
    name: agent.name,
    role: agent.role,
    runtime: agent.runtime,
    repo: agent.repo,
    wakeName: agent.wakeName,
    session: agent.session,
    target: agent.target,
    accent: agent.accent
  };
}

function extractReply(output, promptText) {
  if (!promptText) return '';
  const candidates = [
    promptText,
    promptText.slice(Math.max(0, promptText.length - 80)),
    promptText.split(/\s+/).slice(-8).join(' ')
  ].filter((candidate) => candidate.length >= 12);
  const marker = candidates.find((candidate) => output.includes(candidate));
  if (!marker) return '';
  const after = output.slice(output.lastIndexOf(marker) + marker.length);
  const lines = after
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !line.startsWith('›'))
    .filter((line) => !line.startsWith('• Ran '))
    .filter((line) => !line.startsWith('└ '))
    .filter((line) => !line.startsWith('─'))
    .filter((line) => !line.includes('Use /skills to list available skills'))
    .filter((line) => !line.includes('default · ~/repos/'))
    .filter((line) => !line.includes('Working ('))
    .filter((line) => !line.includes('background terminals running'));
  return lines.join('\n').trim();
}

async function syncPaneReply(agent) {
  const messages = listMessages();
  const lastOut = [...messages].reverse().find((message) =>
    message.agentId === agent.id &&
    message.direction === 'out' &&
    !messages.some((candidate) => candidate.replyTo === message.id)
  );
  if (!lastOut) return null;
  if (messages.some((message) => message.replyTo === lastOut.id)) return null;

  const pane = await run('maw', ['peek', agent.session], 10_000);
  if (!pane.ok) return null;
  const output = stripAnsi(pane.stdout || '');
  const reply = extractReply(output, lastOut.text);
  if (!reply) return null;

  const inbound = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    direction: 'in',
    agentId: agent.id,
    agentName: agent.name,
    text: reply,
    delivered: true,
    replyTo: lastOut.id
  };
  messages.push(inbound);
  saveMessages(messages);
  return inbound;
}

async function waitForPaneReply(agent, attempts = 8) {
  for (let i = 0; i < attempts; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const reply = await syncPaneReply(agent);
    if (reply) return reply;
  }
  return null;
}

async function wakeAgent(agent) {
  const result = await run('maw', ['wake', agent.wakeName], 45_000);
  appendActivity({
    type: 'wake',
    agentId: agent.id,
    ok: result.ok,
    text: result.ok ? `Woke ${agent.name}` : `Wake failed: ${agent.name}`,
    detail: result.stderr || result.stdout || result.error || ''
  });
  return result;
}

async function sendTerminal(agent, text) {
  const typed = await run('tmux', ['send-keys', '-t', agent.target, text], 10_000);
  if (!typed.ok) return typed;

  const firstEnter = await run('tmux', ['send-keys', '-t', agent.target, 'Enter'], 10_000);
  if (!firstEnter.ok) return firstEnter;

  await new Promise((resolve) => setTimeout(resolve, 2000));
  const secondEnter = await run('tmux', ['send-keys', '-t', agent.target, 'Enter'], 10_000);

  appendActivity({
    type: 'send-terminal',
    agentId: agent.id,
    ok: secondEnter.ok,
    text: secondEnter.ok ? `Sent terminal message to ${agent.name}` : `Terminal send failed: ${agent.name}`,
    detail: text.slice(0, 500)
  });
  return secondEnter;
}

async function handleApi(req, res, url) {
  if (req.method === 'GET' && url.pathname === '/api/agents') {
    const panes = await run('maw', ['panes'], 8_000);
    const raw = stripAnsi(panes.stdout || '');
    const enriched = agents.map((agent) => ({
      ...publicAgent(agent),
      active: raw.includes(agent.session),
      paneLine: raw.split('\n').find((line) => line.includes(agent.session)) || ''
    }));
    return sendJson(res, 200, { agents: enriched });
  }

  if (req.method === 'GET' && url.pathname === '/api/messages') {
    for (const agent of agents) {
      await syncPaneReply(agent);
    }
    return sendJson(res, 200, { messages: listMessages() });
  }

  if (req.method === 'POST' && url.pathname === '/api/messages') {
    const body = await readBody(req);
    const agent = findAgent(String(body.agentId || ''));
    const text = String(body.text || '').trim();
    const deliver = body.deliver !== false;
    if (!agent) return sendJson(res, 404, { ok: false, error: 'unknown agent' });
    if (!text) return sendJson(res, 400, { ok: false, error: 'message required' });

    const message = addMessage({
      direction: 'out',
      agentId: agent.id,
      agentName: agent.name,
      text,
      delivered: false
    });

    let result = { ok: true };
    if (deliver) {
      result = await sendTerminal(agent, text);
      message.delivered = result.ok;
      const messages = listMessages().map((item) => item.id === message.id ? message : item);
      writeJson('messages.json', messages);
      if (result.ok) {
        waitForPaneReply(agent).catch(() => {});
      }
    }

    return sendJson(res, result.ok ? 200 : 502, {
      ok: result.ok,
      message,
      error: result.ok ? undefined : (result.stderr || result.error || 'terminal send failed')
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/activity') {
    return sendJson(res, 200, { events: listActivity() });
  }

  if (req.method === 'GET' && url.pathname === '/api/missions') {
    return sendJson(res, 200, { missions: listMissions() });
  }

  if (req.method === 'POST' && url.pathname === '/api/missions') {
    const body = await readBody(req);
    const title = String(body.title || '').trim();
    const owner = String(body.owner || 'beat');
    if (!title) return sendJson(res, 400, { ok: false, error: 'title required' });
    const missions = listMissions();
    const mission = {
      id: `mission-${Date.now()}`,
      title,
      owner,
      stage: 'backlog',
      checklist: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    missions.unshift(mission);
    saveMissions(missions);
    appendActivity({ type: 'mission', ok: true, text: `Created mission: ${title}` });
    return sendJson(res, 200, { ok: true, mission });
  }

  if (req.method === 'PATCH' && url.pathname.startsWith('/api/missions/')) {
    const id = decodeURIComponent(url.pathname.split('/').pop());
    const body = await readBody(req);
    const missions = listMissions();
    const mission = missions.find((item) => item.id === id);
    if (!mission) return sendJson(res, 404, { ok: false, error: 'mission not found' });
    if (body.stage) mission.stage = String(body.stage);
    if (body.checklistText) {
      mission.checklist.push({
        id: `item-${Date.now()}`,
        text: String(body.checklistText).trim(),
        done: false
      });
    }
    if (body.toggleItemId) {
      mission.checklist = mission.checklist.map((item) =>
        item.id === body.toggleItemId ? { ...item, done: !item.done } : item
      );
    }
    mission.updatedAt = new Date().toISOString();
    saveMissions(missions);
    return sendJson(res, 200, { ok: true, mission });
  }

  const wakeMatch = url.pathname.match(/^\/api\/agents\/([^/]+)\/wake$/);
  if (req.method === 'POST' && wakeMatch) {
    const agent = findAgent(decodeURIComponent(wakeMatch[1]));
    if (!agent) return sendJson(res, 404, { ok: false, error: 'unknown agent' });
    const result = await wakeAgent(agent);
    return sendJson(res, result.ok ? 200 : 502, { ok: result.ok, result });
  }

  if (req.method === 'POST' && url.pathname === '/api/agents/wake-all') {
    const results = [];
    for (const agent of agents) {
      const result = await wakeAgent(agent);
      results.push({ agentId: agent.id, ok: result.ok, stdout: result.stdout, stderr: result.stderr });
    }
    return sendJson(res, 200, { ok: results.every((item) => item.ok), results });
  }

  const sendMatch = url.pathname.match(/^\/api\/agents\/([^/]+)\/send$/);
  if (req.method === 'POST' && sendMatch) {
    const agent = findAgent(decodeURIComponent(sendMatch[1]));
    const body = await readBody(req);
    const text = String(body.text || '').trim();
    if (!agent) return sendJson(res, 404, { ok: false, error: 'unknown agent' });
    if (!text) return sendJson(res, 400, { ok: false, error: 'message required' });
    const result = await sendTerminal(agent, text);
    return sendJson(res, result.ok ? 200 : 502, { ok: result.ok, result });
  }

  const paneMatch = url.pathname.match(/^\/api\/agents\/([^/]+)\/pane$/);
  if (req.method === 'GET' && paneMatch) {
    const agent = findAgent(decodeURIComponent(paneMatch[1]));
    if (!agent) return sendJson(res, 404, { ok: false, error: 'unknown agent' });
    const result = await run('maw', ['peek', agent.session], 10_000);
    await syncPaneReply(agent);
    return sendJson(res, result.ok ? 200 : 502, {
      ok: result.ok,
      output: stripAnsi(result.stdout || result.stderr || ''),
      fetchedAt: new Date().toISOString()
    });
  }

  return sendJson(res, 404, { ok: false, error: 'not found' });
}

function serveStatic(req, res, url) {
  const pathname = url.pathname === '/' ? '/index.html' : url.pathname;
  const requested = path.normalize(path.join(publicDir, pathname));
  if (!requested.startsWith(publicDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  fs.readFile(requested, (error, data) => {
    if (error) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const ext = path.extname(requested);
    const type = {
      '.html': 'text/html; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8'
    }[ext] || 'application/octet-stream';
    res.writeHead(200, { 'content-type': type });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${host}:${port}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    serveStatic(req, res, url);
  } catch (error) {
    sendJson(res, 500, { ok: false, error: error.message || 'server error' });
  }
});

server.listen(port, host, () => {
  console.log(`Neverland Playground running at http://${host}:${port}`);
});
