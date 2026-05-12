const REPOS = '/home/asus/repos';

export const agents = [
  {
    id: 'billie',
    name: 'Billie',
    role: 'Primary Orchestrator',
    runtime: 'Gemini CLI',
    repo: `${REPOS}/billie-oracle`,
    wakeName: 'billie',
    session: '01-billie',
    target: '01-billie:0.0',
    accent: '#f59e0b'
  },
  {
    id: 'beat',
    name: 'Beat',
    role: 'Fullstack Engineer',
    runtime: 'CODEX CLI / ChatGPT',
    repo: `${REPOS}/baet-oracle`,
    wakeName: 'baet',
    session: '50-baet',
    target: '50-baet:0.0',
    accent: '#22c55e'
  },
  {
    id: 'michael',
    name: 'Michael',
    role: 'Researcher',
    runtime: 'Gemini CLI',
    repo: `${REPOS}/michael-oracle`,
    wakeName: 'michael',
    session: '50-michael',
    target: '50-michael:0.0',
    accent: '#60a5fa'
  },
  {
    id: 'jeans',
    name: 'Jeans',
    role: 'Orchestration Legacy',
    runtime: 'Claude Code',
    repo: `${REPOS}/jeans-oracle`,
    wakeName: 'jeans',
    session: '01-jeans',
    target: '01-jeans:0.0',
    accent: '#c084fc'
  },
  {
    id: 'annie',
    name: 'Annie',
    role: 'Content Writer (English)',
    runtime: 'Claude Code',
    repo: `${REPOS}/annie-oracle`,
    wakeName: 'annie',
    session: '50-annie',
    target: '50-annie:0.0',
    accent: '#f472b6'
  },
  {
    id: 'nature',
    name: 'Nature',
    role: 'Content Writer (Thai)',
    runtime: 'Gemini CLI',
    repo: `${REPOS}/nature-oracle`,
    wakeName: 'nature',
    session: '50-nature',
    target: '50-nature:0.0',
    accent: '#14b8a6'
  }
];

export function findAgent(id) {
  return agents.find((agent) => agent.id === id);
}
