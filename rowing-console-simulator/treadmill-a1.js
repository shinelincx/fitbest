import { Ecc, QrCode } from 'fitbest-qr-encoder';

const API = '/api/v1';
const LOGIN = '/auth/device-login';
const DEVICE_NAME = 'FITBEST Treadmill A1';
const terminalMessages = {
  expired: '二维码已到期，请重新生成。',
  redeemed: '二维码已领取，请重新生成。',
  cancelled: '扫码请求已取消，请重新生成。',
};

async function request(path, { body, accessToken, keepalive = false, method } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
  const response = await fetch(API + path, {
    method: method || (body === undefined ? 'GET' : 'POST'), headers, keepalive, cache: 'no-store',
    signal: AbortSignal.timeout(8000),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const details = await response.json().catch(() => null);
    const error = new Error(details?.message || 'HTTP ' + response.status);
    error.status = response.status;
    error.retrySeconds = Number(response.headers.get('Retry-After')) || 3;
    throw error;
  }
  return response.json();
}

export function findMachine(serialNo) {
  return request('/machines/by-serial?' + new URLSearchParams({ serialNo }));
}

function drawQr(canvas, value) {
  const qr = QrCode.encodeText(value, Ecc.MEDIUM);
  const quiet = 4, scale = 8;
  canvas.width = canvas.height = (qr.size + quiet * 2) * scale;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000';
  for (let y = 0; y < qr.size; y++) {
    for (let x = 0; x < qr.size; x++) {
      if (qr.getModule(x, y)) ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
    }
  }
}

function credentials({ scanId, deviceSecret }) {
  return { scanId, deviceSecret };
}

function cancelChallenge(challenge) {
  return request(LOGIN + '/cancel', { body: credentials(challenge), keepalive: true }).catch(() => undefined);
}

async function revokeSession(tokens) {
  const logout = (pair) => request('/auth/logout', {
    accessToken: pair.accessToken, body: { refreshToken: pair.refreshToken }, keepalive: true,
  });
  try {
    await logout(tokens);
  } catch (error) {
    if (error.status !== 401) throw error;
    const pair = await request('/auth/refresh', { body: { refreshToken: tokens.refreshToken }, keepalive: true });
    await logout(pair);
  }
}

export function mountTreadmillA1(screen, online, machine, options = {}) {
  screen.innerHTML = `
    <header class="sbar"><span class="live"></span></header>
    <section class="treadmill-main">
      <h1>设备扫码登录</h1>
      <p data-serial hidden></p>
      <p data-instructions>使用 Fitbest 手机端首页的「扫码」。</p>
      <div class="treadmill-qr" data-challenge hidden>
        <canvas role="img"></canvas>
        <p data-expiry></p>
      </div>
      <strong class="treadmill-user" data-user hidden></strong>
      <p role="status"></p>
      <button type="button" class="btn btn--brand" data-start>生成登录二维码</button>
      <button type="button" class="btn" data-cancel hidden>取消扫码</button>
      <button type="button" class="btn" data-logout hidden>退出登录</button>
    </section>`;
  const start = screen.querySelector('[data-start]');
  const cancel = screen.querySelector('[data-cancel]');
  const logout = screen.querySelector('[data-logout]');
  const challengeView = screen.querySelector('[data-challenge]');
  const accountView = screen.querySelector('[data-user]');
  const status = screen.querySelector('[role=status]');
  const expiry = screen.querySelector('[data-expiry]');
  const canvas = screen.querySelector('canvas');
  const instructions = screen.querySelector('[data-instructions]');
  const deviceName = machine?.name || options.deviceName || DEVICE_NAME;
  screen.querySelector('.live').textContent = machine || options.deviceName ? deviceName : 'FITBEST · TREADMILL A1';
  canvas.setAttribute('aria-label', deviceName + ' 设备登录二维码');
  if (machine) {
    const serial = screen.querySelector('[data-serial]');
    serial.textContent = '序列号 ' + machine.serialNo;
    serial.hidden = false;
  }

  let attempt = null;
  let session = null;
  let message = '';
  let resetVersion = 0;
  const connected = () => online && navigator.onLine;

  async function authenticated(owner, path, options = {}) {
    if (session !== owner) throw Error('仪表会话已结束');
    if (!connected()) throw Error('网络已断开');
    const send = () => request(path, { ...options, accessToken: owner.tokens.accessToken });
    const token = owner.tokens.accessToken;
    let result;
    try {
      result = await send();
    } catch (error) {
      if (error.status !== 401 || session !== owner) throw error;
      if (token === owner.tokens.accessToken) {
        owner.refreshing ??= request('/auth/refresh', { body: { refreshToken: owner.tokens.refreshToken } })
          .then((pair) => {
            if (session === owner) owner.tokens = pair;
            else void revokeSession(pair).catch(() => undefined);
          }).finally(() => { owner.refreshing = null; });
        try {
          await owner.refreshing;
        } catch (refreshError) {
          if (refreshError.status === 401 && session === owner) void reset(true);
          throw refreshError;
        }
      }
      if (session !== owner) throw Error('仪表会话已结束');
      result = await send();
    }
    if (session !== owner) throw Error('仪表会话已结束');
    return result;
  }

  function render() {
    challengeView.hidden = !attempt?.challenge;
    instructions.hidden = Boolean(session);
    accountView.hidden = !session?.nickname;
    accountView.textContent = session?.nickname || '';
    start.hidden = Boolean(attempt?.challenge || session);
    start.disabled = Boolean(attempt) || !connected();
    cancel.hidden = !attempt;
    logout.hidden = options.hideLogout || !session;
    const next = connected() ? message : '网络已断开，连接后可继续。';
    if (status.textContent !== next) status.textContent = next;
  }

  function endAttempt(cancelRemote) {
    const previous = attempt;
    attempt = null;
    clearTimeout(previous?.pollTimer);
    if (cancelRemote && previous?.challenge) void cancelChallenge(previous.challenge);
  }

  function tick() {
    if (!attempt?.challenge) return;
    const remaining = Math.ceil((attempt.expiresAt - Date.now()) / 1000);
    if (remaining <= 0) {
      endAttempt(false);
      message = terminalMessages.expired;
      render();
      return;
    }
    expiry.textContent = remaining + ' 秒后到期';
  }

  function schedule(current, seconds = current.challenge.pollIntervalSeconds) {
    clearTimeout(current.pollTimer);
    if (current === attempt && connected() && !current.polling) {
      current.pollTimer = setTimeout(() => void poll(current), seconds * 1000);
    }
  }

  async function poll(current) {
    tick();
    if (attempt !== current || !connected()) return;
    current.polling = true;
    let retrySeconds = current.challenge.pollIntervalSeconds;
    try {
      const result = await request(LOGIN + '/poll', { body: credentials(current.challenge) });
      if (attempt !== current) {
        if (result.status === 'signed_in') void revokeSession(result).catch(() => undefined);
        return;
      }
      if (result.status === 'pending') {
        message = '等待手机扫码确认';
      } else if (result.status === 'signed_in') {
        endAttempt(false);
        const accepted = { tokens: result };
        session = accepted;
        message = '正在核对登录账号…';
        render();
        try {
          const user = await request('/me', { accessToken: result.accessToken });
          if (session !== accepted) return;
          if (user.id !== result.user?.id) throw new Error('账号与登录结果不一致');
          session.nickname = user.nickname || 'Fitbest 用户';
          message = '已登录';
          options.onAccount?.({ user, send: (path, options) => authenticated(accepted, path, options), connected });
          if (options.notifyHost) {
            try {
              window.FitBestLogin?.postMessage(JSON.stringify({
                version: 1,
                type: 'fitbest.login.succeeded',
                user: { id: user.id, nickname: session.nickname },
              }));
            } catch {
              // The page can also be used without an Android host.
            }
          }
        } catch {
          if (session !== accepted) return;
          session = null;
          void revokeSession(result).catch(() => undefined);
          message = '无法核对登录账号，请重新出码。';
        }
      } else {
        endAttempt(true);
        message = terminalMessages[result.status] || '登录请求已结束，请重新生成二维码。';
      }
    } catch (error) {
      if (attempt !== current) return;
      if (error.status === 404) {
        endAttempt(false);
        message = '二维码已失效，请重新生成。';
      } else {
        if (error.status === 429) retrySeconds = error.retrySeconds;
        message = '等待同步登录状态…';
      }
    } finally {
      current.polling = false;
      if (attempt === current || !attempt) render();
      if (attempt === current) schedule(current, retrySeconds);
    }
  }

  start.addEventListener('click', async () => {
    if (attempt || session || !connected()) return;
    const current = {};
    attempt = current;
    message = '正在生成登录二维码…';
    render();
    try {
      const body = machine ? { serialNo: machine.serialNo } : { deviceName };
      const challenge = await request(LOGIN + '/start', { body });
      if (attempt !== current) {
        void cancelChallenge(challenge);
        return;
      }
      current.challenge = challenge;
      current.expiresAt = Date.parse(challenge.expiresAt);
      drawQr(canvas, challenge.qrPayload);
      message = '等待手机扫码确认';
      tick();
      schedule(current);
    } catch (error) {
      if (attempt !== current) return;
      endAttempt(true);
      message = '无法生成二维码，请重试。';
      if (error.status === 429) message = '出码过于频繁，请稍后重试。';
      if (error.status === 404 || error.status === 409) message = '器械已变更，请刷新页面。';
    }
    render();
  });

  cancel.addEventListener('click', () => {
    endAttempt(true);
    message = '已取消扫码';
    render();
  });

  async function reset(report = false) {
    const version = ++resetVersion;
    endAttempt(true);
    const previous = session;
    session = null;
    if (previous) options.onAccount?.(null);
    message = report ? '正在退出登录…' : '';
    render();
    if (!previous) return;
    let result = '已退出登录';
    try { await revokeSession(previous.tokens); }
    catch { result = '仪表已清除会话，服务器退出未确认。'; }
    if (report && version === resetVersion && !attempt && !session) {
      message = result;
      render();
    }
  }

  logout.addEventListener('click', () => void reset(true));
  const onNetwork = () => {
    tick();
    if (attempt?.challenge) schedule(attempt);
    render();
  };
  const onPageHide = () => void reset();
  const timer = setInterval(tick, 1000);
  window.addEventListener('online', onNetwork);
  window.addEventListener('offline', onNetwork);
  window.addEventListener('pagehide', onPageHide);
  render();
  if (options.autoStart) start.click();

  return {
    setOnline(value) {
      if (online === value) return;
      online = value;
      onNetwork();
    },
    reset,
    dispose() {
      clearInterval(timer);
      window.removeEventListener('online', onNetwork);
      window.removeEventListener('offline', onNetwork);
      window.removeEventListener('pagehide', onPageHide);
      void reset();
    },
  };
}
