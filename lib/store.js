import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.join(process.cwd(), 'data');

export function ensureDataDir() {
  fs.mkdirSync(dataDir, { recursive: true });
}

export function readJson(name, fallback) {
  ensureDataDir();
  const file = path.join(dataDir, name);
  if (!fs.existsSync(file)) {
    writeJson(name, fallback);
    return fallback;
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(name, value) {
  ensureDataDir();
  const file = path.join(dataDir, name);
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export function appendActivity(event) {
  ensureDataDir();
  const events = readJson('activity.json', []);
  events.unshift({
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    ...event
  });
  writeJson('activity.json', events.slice(0, 300));
}

export function listActivity() {
  return readJson('activity.json', []);
}

export function listMessages() {
  return readJson('messages.json', []);
}

export function addMessage(message) {
  const messages = listMessages();
  const next = {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toISOString(),
    ...message
  };
  messages.push(next);
  writeJson('messages.json', messages);
  return next;
}

export function saveMessages(messages) {
  writeJson('messages.json', messages);
}

export function listMissions() {
  return readJson('missions.json', [
    {
      id: 'mission-command-center-v01',
      title: 'Build Neverland Playground v0.1',
      owner: 'beat',
      stage: 'active',
      checklist: [
        { id: 'item-agent-registry', text: 'Create agent registry', done: true },
        { id: 'item-terminal-control', text: 'Wire terminal control', done: true },
        { id: 'item-missions', text: 'Create mission board', done: true }
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    }
  ]);
}

export function saveMissions(missions) {
  writeJson('missions.json', missions);
}
