const labels = { VOD: '视频点播', SCENIC: '实景视频', PROGRAM: '训练程序' };

function element(tag, name, text) {
  const node = document.createElement(tag);
  if (name) node.className = name;
  if (text) node.textContent = text;
  return node;
}

function button(text, action, className = 'btn') {
  const node = element('button', className, text);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

function clock(seconds) {
  const value = Math.floor(seconds);
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, '0')}`;
}

function targetsFor(segment) {
  return `${segment.title} · 目标速度 ${segment.speedKph} km/h · 坡度 ${segment.inclinePercent}%`;
}

export function mountTreadmillContent(screen, machineType, online, features = null) {
  const login = screen.querySelector('.treadmill-main');
  const nav = element('nav', 'a1-content-nav');
  nav.setAttribute('aria-label', 'A1 仪表功能');
  const panel = element('section', 'a1-content');
  panel.hidden = true;
  login.before(nav);
  login.after(panel);
  const controls = new Map();
  controls.set('login', button('设备登录', () => show('login')));
  for (const [kind, label] of Object.entries(labels)) controls.set(kind, button(label, () => show(kind)));
  if (features) {
    controls.set('training', button('训练闭环验收', () => show('training')));
    controls.set('challenges', button('挑战管理', () => show('challenges')));
  }
  nav.append(...controls.values());

  let current = 'login';
  let pending;
  let releasePlayer;
  let programOpen = false;
  controls.get(current).setAttribute('aria-pressed', 'true');

  function leave() {
    pending?.abort();
    pending = null;
    releasePlayer?.();
    releasePlayer = null;
    programOpen = false;
  }

  async function loadDirectory(signal) {
    const response = await fetch(`/api/v1/equipment-content?machineType=${encodeURIComponent(machineType)}`, {
      signal, cache: 'no-store',
    });
    if (!response.ok) throw Error('内容加载失败');
    return response.json();
  }

  async function show(kind) {
    leave();
    current = kind;
    if (kind !== 'training' && kind !== 'challenges') features?.close();
    for (const [name, control] of controls) control.setAttribute('aria-pressed', String(name === kind));
    login.hidden = kind !== 'login';
    panel.hidden = kind === 'login';
    panel.replaceChildren();
    if (panel.hidden) return;
    if (kind === 'training' || kind === 'challenges') {
      features.show(kind, panel, () => show('login'), online);
      return;
    }
    const heading = element('h1', '', labels[kind]);
    const status = element('p');
    status.setAttribute('role', 'status');
    panel.append(heading, status);
    if (!online || !navigator.onLine) {
      status.textContent = '网络已断开。';
      panel.append(button('重试', () => show(kind)));
      return;
    }
    status.textContent = '正在加载内容…';
    const request = new AbortController();
    pending = request;
    try {
      const entries = (await loadDirectory(request.signal)).filter(item => item.kind === kind);
      if (request.signal.aborted) return;
      status.textContent = entries.length ? '' : '暂无已发布内容。';
      const cards = element('div', 'a1-content-grid');
      for (const item of entries) {
        const card = button('', () => kind === 'PROGRAM' ? openProgram(item) : play(item), 'a1-content-card');
        if (item.imageUrl) {
          const image = element('img');
          image.alt = '';
          image.loading = 'lazy';
          image.src = item.imageUrl;
          image.addEventListener('error', () => image.replaceWith(element('span', 'a1-cover-placeholder', labels[kind])));
          card.append(image);
        } else {
          card.append(element('span', 'a1-cover-placeholder', labels[kind]));
        }
        card.append(element('strong', '', item.title));
        card.append(element('span', '', [item.coach, item.durationSeconds && clock(item.durationSeconds)].filter(Boolean).join(' · ')));
        cards.append(card);
      }
      panel.append(cards);
    } catch {
      if (request.signal.aborted) return;
      status.textContent = '内容加载失败，请重试。';
      panel.append(button('重新加载', () => show(kind)));
    }
  }

  function openProgram(item) {
    leave();
    const back = button('返回列表', () => show('PROGRAM'));
    panel.replaceChildren(back);
    back.focus();
    programOpen = true;
    releasePlayer = mountProgram(panel, item, async () => {
      if (!online || !navigator.onLine) throw Error('网络已断开');
      const request = new AbortController();
      pending = request;
      const entries = await loadDirectory(request.signal);
      return entries.find(entry => entry.kind === 'PROGRAM' && entry.id === item.id);
    });
  }

  function play(item) {
    leave();
    const back = button('返回列表', () => show(item.kind));
    const heading = element('h1', '', item.title);
    const status = element('p');
    status.setAttribute('role', 'status');
    const video = element('video');
    video.preload = 'metadata';
    video.playsInline = true;
    video.controls = item.kind !== 'SCENIC';
    video.setAttribute('aria-label', item.title);
    if (item.imageUrl) video.poster = item.imageUrl;
    let scenic;
    panel.replaceChildren(back, heading, video);
    back.focus();
    if (item.description) panel.append(element('p', '', item.description));
    if (item.kind === 'SCENIC') scenic = scenicControls(video, item.referenceKph, status, panel);
    const segments = item.segments ?? [];
    if (segments.length || item.coach) {
      const targets = element('p');
      targets.dataset.targets = '';
      targets.setAttribute('aria-live', 'polite');
      const update = () => {
        let end = 0;
        const segment = segments.find(part => {
          end += part.seconds;
          return video.currentTime < end;
        });
        const text = [item.coach, segment && targetsFor(segment)]
          .filter(Boolean).join(' · ');
        if (targets.textContent !== text) targets.textContent = text;
      };
      update();
      video.addEventListener('timeupdate', update);
      video.addEventListener('seeked', update);
      panel.append(targets);
    }
    const retry = button('重试播放', () => play(item));
    retry.hidden = true;
    video.addEventListener('error', () => {
      status.textContent = '暂时无法播放视频。';
      retry.hidden = false;
    });
    panel.append(status, retry);
    video.src = item.videoUrl;
    releasePlayer = () => {
      scenic?.stop();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }

  return {
    setOnline(value) {
      if (online === value) return;
      online = value;
      if (current !== 'login' && !programOpen) void show(current);
    },
    reset() { void show('login'); },
    dispose() { leave(); },
  };
}

function mountProgram(panel, item, loadPublished) {
  const heading = element('h1');
  const description = element('p');
  const duration = element('p');
  const overview = element('ol', 'a1-program-segments');
  const status = element('p');
  status.setAttribute('role', 'status');
  panel.append(heading, description, duration, overview, status);

  const targets = element('p');
  targets.dataset.programTarget = '';
  targets.setAttribute('aria-live', 'polite');
  const time = element('p');
  time.dataset.programTime = '';
  const controls = element('div', 'a1-player-controls');
  let segments = [];
  let total = 0;
  let state = 'ready';
  let elapsed = 0;
  let startedAt = null;
  let timer;
  let disposed = false;

  function useSnapshot(snapshot) {
    segments = snapshot.segments ?? [];
    total = segments.reduce((seconds, segment) => seconds + segment.seconds, 0);
    heading.textContent = snapshot.title;
    description.textContent = snapshot.description ?? '';
    description.hidden = !snapshot.description;
    duration.textContent = `总时长 ${clock(total)}`;
    overview.replaceChildren(...segments.map(segment => element('li', '', `${targetsFor(segment)} · ${clock(segment.seconds)}`)));
  }

  function updateText(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function elapsedNow() {
    return Math.min(total, elapsed + (startedAt === null ? 0 : (performance.now() - startedAt) / 1000));
  }

  function stopClock() {
    elapsed = elapsedNow();
    startedAt = null;
    clearInterval(timer);
  }

  function finish() {
    stopClock();
    state = elapsed >= total ? 'completed' : 'ended';
    render();
  }

  const start = button('开始训练', async () => {
    if (state !== 'paused') {
      start.disabled = true;
      status.textContent = '正在核对已发布程序…';
      try {
        const published = await loadPublished();
        if (disposed) return;
        if (!published?.segments?.length) {
          status.textContent = '程序已下架或没有可运行的分段，请返回列表。';
          return;
        }
        useSnapshot(published);
        elapsed = 0;
      } catch {
        if (!disposed) status.textContent = '无法核对已发布程序，请检查网络后重试。';
        return;
      } finally {
        if (!disposed) start.disabled = false;
      }
    }
    state = 'running';
    startedAt = performance.now();
    timer = setInterval(render, 100);
    render();
    pause.focus();
  });
  const pause = button('暂停', () => {
    stopClock();
    state = elapsed >= total ? 'completed' : 'paused';
    render();
    start.focus();
  });
  const end = button('结束训练', () => {
    finish();
    start.focus();
  });
  controls.append(start, pause, end);
  panel.append(targets, time, controls);

  function render() {
    const played = elapsedNow();
    if (state === 'running' && played >= total) {
      finish();
      return;
    }
    let boundary = 0;
    const segment = segments.find(part => (boundary += part.seconds) > played);
    updateText(targets, segment ? targetsFor(segment) : '');
    updateText(time, `本段剩余 ${clock(Math.ceil(Math.max(0, boundary - played)))} · 全程剩余 ${clock(Math.ceil(total - played))}`);
    const notice = {
      ready: '准备开始', running: '训练进行中', paused: '训练已暂停',
      ended: `训练已结束 · 已训练 ${clock(played)}`, completed: `训练已完成 · 已训练 ${clock(played)}`,
    }[state];
    updateText(status, notice);
    updateText(start, state === 'paused' ? '继续训练' : state === 'ready' ? '开始训练' : '重新开始');
    start.hidden = state === 'running';
    pause.hidden = state !== 'running';
    end.hidden = state !== 'running' && state !== 'paused';
  }

  useSnapshot(item);
  render();
  return () => { disposed = true; stopClock(); };
}

function scenicControls(video, reference, status, panel) {
  const controls = element('div', 'a1-player-controls');
  const name = element('label', '', '模拟速度 km/h');
  const range = element('input');
  range.type = 'range';
  range.min = '0';
  range.max = '20';
  range.step = '0.5';
  range.value = '0';
  const score = element('p');
  score.dataset.score = '';
  let seconds = 0;
  let distance = 0;
  let last = performance.now();
  let speed = 0;
  let finished = false;
  name.append(range);
  const end = button('结束模拟', () => finish());
  end.disabled = true;
  controls.append(name, button('开始', () => setSpeed(reference)), button('暂停', () => setSpeed(0)), end);
  panel.append(controls, score);

  function tick() {
    const now = performance.now();
    if (!video.paused && !video.ended && video.readyState >= 3) {
      const elapsed = Math.min(now - last, 1000) / 1000;
      seconds += elapsed;
      distance += speed * elapsed / 3600;
    }
    last = now;
    score.textContent = `${clock(seconds)} · ${distance.toFixed(2)} km · ${speed.toFixed(1)} km/h`;
  }

  function setSpeed(value) {
    if (finished) return;
    tick();
    range.value = String(value);
    speed = Number(range.value);
    if (speed === 0) {
      video.pause();
    } else {
      end.disabled = false;
      video.playbackRate = Math.max(0.25, Math.min(4, speed / reference));
      void video.play().catch(error => {
        if (error.name !== 'AbortError') status.textContent = '无法播放，请重试或返回列表。';
      });
    }
    tick();
  }

  function finish() {
    if (finished) return;
    setSpeed(0);
    finished = true;
    clearInterval(timer);
    range.disabled = true;
    controls.querySelectorAll('button').forEach(control => { control.disabled = true; });
    status.textContent = `模拟结束 · ${clock(seconds)} · ${distance.toFixed(2)} km`;
  }

  range.addEventListener('input', () => setSpeed(Number(range.value)));
  video.addEventListener('ended', finish);
  const timer = setInterval(tick, 250);
  tick();
  return { stop() { clearInterval(timer); } };
}
