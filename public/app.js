const state = {
  agents: [],
  selected: 'billie',
  messages: [],
  missions: [],
  activity: []
};

const stages = ['backlog', 'active', 'waiting', 'review', 'done'];

const el = {
  agents: document.querySelector('#agents'),
  selectedAgent: document.querySelector('#selectedAgent'),
  chatLog: document.querySelector('#chatLog'),
  messageInput: document.querySelector('#messageInput'),
  sendMessage: document.querySelector('#sendMessage'),
  peekPane: document.querySelector('#peekPane'),
  paneOutput: document.querySelector('#paneOutput'),
  wakeAll: document.querySelector('#wakeAll'),
  refreshAgents: document.querySelector('#refreshAgents'),
  missionForm: document.querySelector('#missionForm'),
  missionTitle: document.querySelector('#missionTitle'),
  missionOwner: document.querySelector('#missionOwner'),
  missions: document.querySelector('#missions'),
  activity: document.querySelector('#activity')
};

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(options.headers || {})
    }
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.ok === false) {
    throw new Error(json.error || `Request failed: ${res.status}`);
  }
  return json;
}

function selectedAgent() {
  return state.agents.find((agent) => agent.id === state.selected) || state.agents[0];
}

function renderAgents() {
  el.agents.innerHTML = state.agents.map((agent) => `
    <button class="agent-card ${agent.id === state.selected ? 'active' : ''}" data-agent="${agent.id}" style="border-left-color:${agent.accent}">
      <div class="agent-name">
        <span style="color:${agent.accent}">${agent.name}</span>
        <span>${agent.active ? 'live' : 'off'}</span>
      </div>
      <div class="agent-meta">
        ${agent.role}<br>
        ${agent.runtime}<br>
        ${agent.session}
      </div>
    </button>
  `).join('');

  el.agents.querySelectorAll('[data-agent]').forEach((button) => {
    button.addEventListener('click', () => {
      state.selected = button.dataset.agent;
      render();
      peekPane();
    });
  });

  const agent = selectedAgent();
  if (agent) {
    el.selectedAgent.innerHTML = `
      <strong style="color:${agent.accent}">${agent.name}</strong>
      · ${agent.role}
      · ${agent.target}
      <button class="ghost small" id="wakeOne">Wake</button>
    `;
    document.querySelector('#wakeOne').addEventListener('click', wakeSelected);
  }
}

function renderMessages() {
  const agent = selectedAgent();
  const messages = state.messages.filter((message) => !agent || message.agentId === agent.id);
  el.chatLog.innerHTML = messages.map((message) => `
    <div class="bubble ${message.direction === 'in' ? 'inbound' : ''}">
      ${escapeHtml(message.text)}
      <small>${message.direction === 'in' ? message.agentName : 'Poon'} · ${new Date(message.ts).toLocaleTimeString()} · ${message.delivered ? 'delivered' : 'logged'}</small>
    </div>
  `).join('');
  el.chatLog.scrollTop = el.chatLog.scrollHeight;
}

function renderMissionOwners() {
  el.missionOwner.innerHTML = state.agents.map((agent) =>
    `<option value="${agent.id}">${agent.name}</option>`
  ).join('');
}

function renderMissions() {
  el.missions.innerHTML = stages.map((stage) => {
    const cards = state.missions.filter((mission) => mission.stage === stage);
    return `
      <section class="stage">
        <h2>${stage} · ${cards.length}</h2>
        ${cards.map(renderMissionCard).join('')}
      </section>
    `;
  }).join('');

  el.missions.querySelectorAll('[data-stage]').forEach((button) => {
    button.addEventListener('click', () => updateMission(button.dataset.id, { stage: button.dataset.stage }));
  });
  el.missions.querySelectorAll('[data-toggle]').forEach((input) => {
    input.addEventListener('change', () => updateMission(input.dataset.id, { toggleItemId: input.dataset.toggle }));
  });
  el.missions.querySelectorAll('[data-add-item]').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = form.querySelector('input');
      updateMission(form.dataset.addItem, { checklistText: input.value });
      input.value = '';
    });
  });
}

function renderMissionCard(mission) {
  const index = stages.indexOf(mission.stage);
  const owner = state.agents.find((agent) => agent.id === mission.owner);
  return `
    <article class="mission-card">
      <h3>${escapeHtml(mission.title)}</h3>
      <div class="agent-meta" style="color:${owner?.accent || '#888'}">${owner?.name || mission.owner}</div>
      ${(mission.checklist || []).map((item) => `
        <label class="check-item">
          <input type="checkbox" ${item.done ? 'checked' : ''} data-id="${mission.id}" data-toggle="${item.id}">
          <span>${escapeHtml(item.text)}</span>
        </label>
      `).join('')}
      <form class="mission-tools" data-add-item="${mission.id}">
        <input placeholder="Checklist item">
        <button class="ghost small" type="submit">Add</button>
      </form>
      <div class="mission-tools">
        <button class="ghost small" data-id="${mission.id}" data-stage="${stages[Math.max(0, index - 1)]}" ${index === 0 ? 'disabled' : ''}>Left</button>
        <button class="ghost small" data-id="${mission.id}" data-stage="${stages[Math.min(stages.length - 1, index + 1)]}" ${index === stages.length - 1 ? 'disabled' : ''}>Right</button>
      </div>
    </article>
  `;
}

function renderActivity() {
  el.activity.innerHTML = state.activity.slice(0, 80).map((event) => `
    <div class="activity-item">
      ${escapeHtml(event.text || event.type)}
      <br><span>${new Date(event.ts).toLocaleString()}</span>
    </div>
  `).join('');
}

function render() {
  renderAgents();
  renderMessages();
  renderMissionOwners();
  renderMissions();
  renderActivity();
}

async function loadAll() {
  const [agents, messages, missions, activity] = await Promise.all([
    api('/api/agents'),
    api('/api/messages'),
    api('/api/missions'),
    api('/api/activity')
  ]);
  state.agents = agents.agents;
  state.messages = messages.messages;
  state.missions = missions.missions;
  state.activity = activity.events;
  if (!state.agents.some((agent) => agent.id === state.selected)) {
    state.selected = state.agents[0]?.id || 'billie';
  }
  render();
}

async function wakeSelected() {
  const agent = selectedAgent();
  if (!agent) return;
  await api(`/api/agents/${agent.id}/wake`, { method: 'POST', body: '{}' });
  await loadAll();
}

async function wakeAll() {
  el.wakeAll.disabled = true;
  try {
    await api('/api/agents/wake-all', { method: 'POST', body: '{}' });
    await loadAll();
  } finally {
    el.wakeAll.disabled = false;
  }
}

async function sendMessage() {
  const agent = selectedAgent();
  const text = el.messageInput.value.trim();
  if (!agent || !text) return;
  el.sendMessage.disabled = true;
  try {
    const result = await api('/api/messages', {
      method: 'POST',
      body: JSON.stringify({ agentId: agent.id, text, deliver: true })
    });
    state.messages.push(result.message);
    el.messageInput.value = '';
    renderMessages();
    await peekPane();
    await refreshActivity();
  } catch (error) {
    alert(error.message);
  } finally {
    el.sendMessage.disabled = false;
  }
}

async function peekPane() {
  const agent = selectedAgent();
  if (!agent) return;
  el.paneOutput.textContent = 'Loading pane...';
  try {
    const result = await api(`/api/agents/${agent.id}/pane`);
    el.paneOutput.textContent = result.output || '(empty pane)';
  } catch (error) {
    el.paneOutput.textContent = error.message;
  }
}

async function createMission(event) {
  event.preventDefault();
  const title = el.missionTitle.value.trim();
  if (!title) return;
  const result = await api('/api/missions', {
    method: 'POST',
    body: JSON.stringify({ title, owner: el.missionOwner.value })
  });
  state.missions.unshift(result.mission);
  el.missionTitle.value = '';
  renderMissions();
  await refreshActivity();
}

async function updateMission(id, patch) {
  const result = await api(`/api/missions/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  });
  state.missions = state.missions.map((mission) => mission.id === id ? result.mission : mission);
  renderMissions();
}

async function refreshActivity() {
  const activity = await api('/api/activity');
  state.activity = activity.events;
  renderActivity();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}

el.refreshAgents.addEventListener('click', loadAll);
el.wakeAll.addEventListener('click', wakeAll);
el.sendMessage.addEventListener('click', sendMessage);
el.peekPane.addEventListener('click', peekPane);
el.missionForm.addEventListener('submit', createMission);
el.messageInput.addEventListener('keydown', (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
    event.preventDefault();
    sendMessage();
  }
});

loadAll().then(peekPane);
setInterval(loadAll, 5000);
