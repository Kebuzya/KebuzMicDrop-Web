import { canReconnectAutomatically, normalizeServer, requestQueue, SERVER_KEY, validateName } from './api.js';
import './styles.css';

const byId = (id) => document.getElementById(id);
const connectionPanel = byId('connection-panel');
const connectionForm = byId('connection-form');
const connectionStatus = byId('connection-status');
const connectionMessage = byId('connection-message');
const toggleConnection = byId('toggle-connection');
const serverInput = byId('server-address');
const connectButton = byId('connect');
const dashboard = byId('dashboard');
const performer = byId('performer');
const upNext = byId('up-next');
const advanceButton = byId('advance');
const reloadButton = byId('reload-queue');
const queueTitle = byId('queue-title');
const queueCount = byId('queue-count');
const emptyQueue = byId('empty-queue');
const waitingList = byId('waiting-list');
const participantForm = byId('participant-form');
const nameInput = byId('participant-name');
const nameMessage = byId('name-message');
const addButton = byId('add-participant');
const notice = byId('notice');

let server = null;
let queue = null;
let renderedQueue;
let online = false;
let busy = false;
let connecting = false;

function showNotice(message = '', kind = 'error') {
  notice.dataset.kind = kind;
  notice.textContent = message;
  notice.hidden = !message;
}

function showConnectionPanel(visible) {
  connectionPanel.hidden = !visible;
  toggleConnection.setAttribute('aria-expanded', String(visible));
}

function renderWaitingList() {
  const waiting = queue?.waiting ?? [];
  emptyQueue.hidden = waiting.length > 0;
  emptyQueue.textContent = queue ? 'Пока никто не записан.' : 'Подключитесь к серверу, чтобы увидеть очередь.';
  waitingList.hidden = waiting.length === 0;
  queueCount.hidden = !queue;
  queueCount.textContent = waiting.length;
  queueCount.setAttribute('aria-label', `Ожидают: ${waiting.length}`);
  waitingList.replaceChildren();

  for (const [index, participant] of waiting.entries()) {
    const row = document.createElement('li');
    const position = document.createElement('span');
    const name = document.createElement('span');
    const remove = document.createElement('button');
    position.className = 'position';
    position.setAttribute('aria-hidden', 'true');
    position.textContent = index + 1;
    name.className = 'waiting-name';
    name.textContent = participant.name;
    remove.type = 'button';
    remove.className = 'button button-remove';
    remove.textContent = 'Снять';
    remove.setAttribute('aria-label', `Снять с очереди: ${participant.name}, место ${index + 1}`);
    remove.addEventListener('click', async () => {
      await updateQueue({ path: `/api/queue/${participant.id}`, method: 'DELETE' });
      if (!remove.isConnected && document.activeElement === document.body) queueTitle.focus();
    });
    row.append(position, name, remove);
    waitingList.append(row);
  }
}

function render() {
  if (renderedQueue !== queue) {
    renderWaitingList();
    renderedQueue = queue;
  }

  const current = queue?.current;
  const next = queue?.waiting[0];
  const canEdit = online && !busy;
  const status = connecting ? 'connecting' : online ? 'online' : server ? 'offline' : 'idle';
  const statusText = {
    connecting: 'Подключение…',
    online: 'Сервер подключён',
    offline: 'Связь потеряна',
    idle: 'Нет подключения',
  };
  connectionStatus.dataset.status = status;
  connectionStatus.textContent = statusText[status];
  connectionStatus.title = server ?? '';
  toggleConnection.hidden = !server;
  toggleConnection.disabled = busy;
  serverInput.disabled = busy;
  connectButton.disabled = busy;
  connectButton.textContent = connecting ? 'Подключение…' : 'Подключить';

  dashboard.dataset.online = String(online);
  performer.textContent = current?.name ?? 'Сцена свободна';
  performer.dataset.active = String(Boolean(current));
  upNext.hidden = !next;
  upNext.textContent = next ? `Далее: ${next.name}` : '';
  advanceButton.textContent = current
    ? next ? 'Следующий участник' : 'Завершить выступление'
    : 'Начать выступление';
  advanceButton.disabled = !canEdit || (!current && !next);
  nameInput.disabled = !canEdit;
  addButton.disabled = !canEdit;
  reloadButton.disabled = !server || busy;
  waitingList.querySelectorAll('button').forEach((button) => { button.disabled = !canEdit; });
}

async function connect(origin) {
  busy = true;
  connecting = true;
  connectionMessage.textContent = '';
  serverInput.removeAttribute('aria-invalid');
  showNotice();
  render();

  let success = false;
  let saved = true;
  try {
    const state = await requestQueue(origin);
    server = origin;
    queue = state;
    online = true;
    serverInput.value = origin;
    nameInput.value = '';
    nameMessage.textContent = '';
    nameInput.removeAttribute('aria-invalid');
    showConnectionPanel(false);
    success = true;
    try {
      localStorage.setItem(SERVER_KEY, origin);
    } catch {
      saved = false;
    }
  } catch (error) {
    if (server === origin && error.connection) online = false;
    connectionMessage.textContent = error.message;
    serverInput.setAttribute('aria-invalid', 'true');
  } finally {
    busy = false;
    connecting = false;
    render();
  }

  if (success && !saved) showNotice('Браузер не смог запомнить адрес сервера.', 'info');
  return success;
}

async function updateQueue(options = {}) {
  if (busy || !server || (!online && options.method)) return false;
  busy = true;
  showNotice();
  render();

  try {
    queue = await requestQueue(server, options);
    online = true;
    return true;
  } catch (error) {
    if (error.state) queue = error.state;
    if (error.connection) online = false;
    showNotice(error.message);
    return false;
  } finally {
    busy = false;
    render();
  }
}

connectionForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy) return;
  let origin;
  try {
    origin = normalizeServer(serverInput.value);
  } catch (error) {
    connectionMessage.textContent = error.message;
    serverInput.setAttribute('aria-invalid', 'true');
    serverInput.focus();
    return;
  }

  if (await connect(origin)) nameInput.focus();
  else serverInput.focus();
});

toggleConnection.addEventListener('click', () => {
  const opening = connectionPanel.hidden;
  showConnectionPanel(opening);
  if (opening) {
    serverInput.value = server ?? '';
    connectionMessage.textContent = '';
    serverInput.removeAttribute('aria-invalid');
    serverInput.focus();
  }
});

participantForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (busy || !online) return;
  nameMessage.textContent = '';
  nameInput.removeAttribute('aria-invalid');
  let name;
  try {
    name = validateName(nameInput.value);
  } catch (error) {
    nameMessage.textContent = error.message;
    nameInput.setAttribute('aria-invalid', 'true');
    nameInput.focus();
    return;
  }
  if (await updateQueue({ method: 'POST', body: { name } })) nameInput.value = '';
  if (online) nameInput.focus();
});

advanceButton.addEventListener('click', () => updateQueue({
  path: '/api/next',
  method: 'POST',
  body: { expectedCurrentId: queue?.current?.id ?? null },
}));
reloadButton.addEventListener('click', () => updateQueue());

render();
void (async () => {
  try {
    const stored = localStorage.getItem(SERVER_KEY);
    if (!stored) return;
    const origin = normalizeServer(stored);
    serverInput.value = origin;
    const automatic = await canReconnectAutomatically(location.href, origin, navigator.permissions);
    if (automatic && !server && !busy && serverInput.value === origin) await connect(origin);
  } catch {
    // The form remains available when storage is disabled or its saved value is malformed.
  }
})();
