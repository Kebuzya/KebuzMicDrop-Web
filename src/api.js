export const SERVER_KEY = 'kebuzmicdrop.server';
export const MAX_NAME_LENGTH = 60;

const UUID_V4 = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

export class ApiError extends Error {
  constructor(message, { state, connection = false } = {}) {
    super(message);
    this.state = state;
    this.connection = connection;
  }
}

export function normalizeServer(value) {
  const raw = value.trim();
  const message = 'Укажите адрес сервера, например localhost:3000.';
  if (!raw || /[\s\\?#]/u.test(raw)) throw new Error(message);

  const explicitProtocol = /^[a-z][a-z\d+.-]*:\/\//i.test(raw);
  const authority = explicitProtocol ? raw.slice(raw.indexOf('://') + 3) : raw;
  const originOnlyMessage = 'Укажите адрес HTTP или HTTPS без пути и учётных данных.';
  if (!/^[^/@]+\/?$/.test(authority)) throw new Error(originOnlyMessage);

  let url;
  try {
    url = new URL(explicitProtocol ? raw : `http://${raw}`);
  } catch {
    throw new Error(message);
  }

  if (!['http:', 'https:'].includes(url.protocol)) throw new Error(originOnlyMessage);

  return url.origin;
}

export function validateName(value) {
  const name = value.normalize('NFC').trim();
  if (!/\p{L}/u.test(name)) throw new Error('Введите имя участника с хотя бы одной буквой.');
  if ([...name].length > MAX_NAME_LENGTH) throw new Error('Имя может содержать до 60 символов.');
  if (/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name.replace(/[\u200C\u200D]/gu, ''))) {
    throw new Error('Уберите переносы строк и управляющие символы из имени.');
  }
  return name;
}

export async function canReconnectAutomatically(page, server, permissions) {
  if (LOOPBACK.has(new URL(page).hostname)) return true;
  if (!LOOPBACK.has(new URL(server).hostname)) return false;

  try {
    return (await permissions.query({ name: 'loopback-network' })).state === 'granted';
  } catch {
    return false;
  }
}

function isParticipant(item) {
  return item && typeof item.id === 'string' && UUID_V4.test(item.id) && typeof item.name === 'string';
}

function isQueue(value) {
  return value?.service === 'kebuzmicdrop'
    && (value.current === null || isParticipant(value.current))
    && Array.isArray(value.waiting)
    && value.waiting.every(isParticipant);
}

export async function requestQueue(origin, {
  path = '/api/queue',
  method = 'GET',
  body,
  fetcher = globalThis.fetch,
} = {}) {
  let response;
  try {
    const target = new URL(origin);
    const isLoopbackHttp = target.protocol === 'http:' && LOOPBACK.has(target.hostname);
    response = await fetcher(`${origin}${path}`, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      ...(isLoopbackHttp && { targetAddressSpace: 'loopback' }),
      ...(body !== undefined && {
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    });
  } catch {
    throw new ApiError('Сервер недоступен. Проверьте адрес, запущен ли контейнер и разрешён ли доступ к локальной сети в браузере.', { connection: true });
  }

  const validContentType = response.headers.get('Content-Type')?.toLowerCase().startsWith('application/json');
  const payload = validContentType ? await response.json().catch(() => null) : null;
  if (!response.ok) {
    if (typeof payload?.code !== 'string' || typeof payload?.message !== 'string') {
      throw new ApiError('По этому адресу нет доступного API KebuzMicDrop.', { connection: true });
    }

    throw new ApiError(payload.message, {
      state: isQueue(payload.state) ? payload.state : undefined,
      connection: response.status >= 500,
    });
  }
  if (!isQueue(payload)) {
    throw new ApiError('По этому адресу нет доступного API KebuzMicDrop.', { connection: true });
  }

  return payload;
}
