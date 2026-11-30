const labels = {
  featured: '推荐', discover: '公开挑战', mine: '我的挑战', created: '我创建的',
  coming: '即将开始', ongoing: '进行中', finished: '已结束',
  goal: '目标', race: '竞赛', duration: '时长（秒）', distance: '距离（米）',
  calories: '热量（千卡）', count: '次数',
};

function element(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function button(text, click) {
  const node = element('button', text, 'btn');
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}

function status() {
  const node = element('p');
  node.setAttribute('role', 'status');
  return node;
}

function select(options, value) {
  const node = element('select');
  for (const [key, name] of Object.entries(options)) {
    const option = element('option', name);
    option.value = key;
    node.append(option);
  }
  node.value = value;
  return node;
}

function field(label, node) {
  const wrapper = element('label', label);
  wrapper.append(node);
  return wrapper;
}

function number(value) {
  return new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 }).format(value);
}

function workoutPanel(account) {
  const root = element('div', '', 'a1-tools');
  const notice = status();
  const metrics = element('p');
  metrics.dataset.workoutMetrics = '';
  let training;
  let timer;
  let stopped = false;
  let syncing = false;
  const storagePrefix = 'fitbest:a1-acceptance:' + account.user.id + ':';
  const speed = element('input');
  speed.type = 'number';
  speed.min = '1';
  speed.max = '20';
  speed.step = '0.5';
  speed.value = '6';
  const start = button('开始模拟训练', () => {
    if (!speed.reportValidity()) return;
    training = {
      id: crypto.randomUUID(), startedAt: new Date().toISOString(), last: performance.now(),
      speed: speed.valueAsNumber, seconds: 0, meters: 0,
    };
    timer = setInterval(update, 200);
    notice.textContent = '训练进行中';
    render();
  });
  const pause = button('暂停训练', () => {
    if (training.last !== null) {
      update();
      training.last = null;
      notice.textContent = '已暂停';
    } else {
      training.last = performance.now();
      notice.textContent = '训练进行中';
    }
    render();
  });
  const finish = button('结束训练', () => {
    update();
    training.endedAt = new Date().toISOString();
    training.last = null;
    clearInterval(timer);
    notice.textContent = '训练已结束，请保存或放弃。';
    render();
  });
  const save = button('保存训练', () => {
    if (!training?.endedAt || Math.floor(training.seconds) < 1) return;
    const payload = {
      trainingId: training.id, durationSec: Math.floor(training.seconds), distanceM: Math.round(training.meters),
      calories: Math.round(training.meters / 20), startedAt: training.startedAt, endedAt: training.endedAt,
    };
    try {
      localStorage.setItem(storagePrefix + training.id, JSON.stringify(payload));
    } catch {
      notice.textContent = '无法写入本机待传队列，请释放存储后重试。';
      return;
    }
    training = null;
    notice.textContent = '训练已保存到本机，待同步';
    render();
    void sync();
  });
  const discard = button('放弃训练', () => {
    clearInterval(timer);
    training = null;
    notice.textContent = '已放弃本次训练';
    render();
  });
  const retry = button('重试同步', () => void sync());
  const queued = () => Object.keys(localStorage).filter(key => key.startsWith(storagePrefix));

  speed.required = true;
  speed.addEventListener('change', () => {
    if (training && !training.endedAt && speed.checkValidity()) {
      update();
      training.speed = speed.valueAsNumber;
    }
  });
  const controls = element('div', '', 'a1-actions');
  controls.append(start, pause, finish, save, discard, retry);
  root.append(element('h1', '训练闭环验收'), element('p', 'FB-TM-001 · ' + account.user.nickname),
    field('模拟速度（km/h）', speed), metrics, controls, notice);

  function update() {
    if (!training) return;
    if (training.last !== null) {
      const now = performance.now();
      const seconds = (now - training.last) / 1000;
      training.last = now;
      training.seconds += seconds;
      training.meters += training.speed * seconds / 3.6;
    }
    const value = Math.floor(training.seconds);
    const distance = Math.round(training.meters);
    const average = value ? distance * 3.6 / value : 0;
    const next = Math.floor(value / 60) + ':' + String(value % 60).padStart(2, '0') + ' · '
      + number(distance) + ' 米 · ' + number(training.endedAt ? average : training.speed) + ' km/h · '
      + Math.round(distance / 20) + ' kcal';
    if (metrics.textContent !== next) metrics.textContent = next;
  }

  function render() {
    start.hidden = Boolean(training);
    pause.hidden = finish.hidden = !training || Boolean(training.endedAt);
    pause.textContent = training?.last === null ? '恢复训练' : '暂停训练';
    discard.hidden = save.hidden = !training?.endedAt;
    save.disabled = !training?.endedAt || Math.floor(training.seconds) < 1;
    speed.disabled = Boolean(training?.endedAt);
    retry.hidden = !queued().length;
    retry.disabled = syncing || !account.connected();
    if (training) update();
    else metrics.textContent = '';
  }

  async function sync() {
    if (stopped || syncing || !account.connected()) {
      if (!stopped) render();
      return;
    }
    const keys = queued();
    if (!keys.length) return;
    syncing = true;
    render();
    let failed = false;
    let deleted = false;
    for (const key of keys) {
      if (stopped) break;
      const stored = localStorage.getItem(key);
      if (!stored) continue;
      try {
        await account.send('/a1-acceptance/sessions', { body: JSON.parse(stored) });
        localStorage.removeItem(key);
      } catch (error) {
        if (stopped) break;
        if (error.status === 410) {
          localStorage.removeItem(key);
          deleted = true;
        } else {
          notice.textContent = '需重试 · ' + error.message;
          failed = true;
          break;
        }
      }
    }
    syncing = false;
    if (stopped) return;
    if (!failed) notice.textContent = deleted ? '已跳过删除的记录' : '训练已同步';
    render();
    if (!failed && queued().length) void sync();
  }

  if (queued().length) notice.textContent = '有待同步的训练';
  render();
  return { root, sync, dispose() { stopped = true; clearInterval(timer); root.replaceChildren(); } };
}

function challengePanel(account, canAccept) {
  const root = element('div', '', 'a1-tools');
  const notice = status();
  const body = element('div', '', 'a1-tools');
  const tabs = element('div', '', 'a1-actions');
  const actions = element('div', '', 'a1-actions');
  const filters = element('div', '', 'a1-tools');
  const state = select({ '': '全部状态', coming: labels.coming, ongoing: labels.ongoing, finished: labels.finished }, '');
  const scope = select({ true: '验收挑战', false: '正式挑战' }, canAccept ? 'true' : 'false');
  let tab = 'featured';
  let page = 1;
  let version = 0;
  let working = false;
  let refresh = () => list();
  const api = (path = '', options) => account.send('/challenges' + path, options);
  for (const name of ['featured', 'discover', 'mine', 'created']) {
    const control = button(labels[name], () => { tab = name; page = 1; void list(); });
    control.dataset.tab = name;
    tabs.append(control);
  }
  const code = element('input');
  code.inputMode = 'numeric';
  code.pattern = '[0-9]{6}';
  code.maxLength = 6;
  code.required = true;
  const joinForm = element('form', '', 'a1-actions');
  const join = element('button', '加入私人挑战', 'btn');
  joinForm.append(field('六位通关码', code), join);
  joinForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void write(join, async () => {
      const item = await api('/join-by-code', { body: { code: code.value } });
      code.value = '';
      scope.value = String(item.acceptance);
      await detail(item.id);
    });
  });
  actions.append(button('创建挑战', () => form()), button('刷新挑战', () => void refresh()));
  const scopeField = field('挑战范围', scope);
  scopeField.hidden = !canAccept;
  filters.append(field('状态', state), joinForm);
  root.append(element('h1', '挑战管理'), scopeField, tabs, actions, filters, notice, body);
  state.addEventListener('change', () => { page = 1; void list(); });
  scope.addEventListener('change', () => { page = 1; void list(); });

  async function read(task, draw) {
    const current = ++version;
    body.replaceChildren();
    notice.textContent = '正在加载…';
    try {
      const value = await task();
      if (current !== version) return;
      notice.textContent = '';
      draw(value);
    } catch (error) {
      if (current === version) notice.textContent = error.message;
    }
  }

  async function write(control, perform) {
    if (working) return;
    working = true;
    control.disabled = true;
    notice.textContent = '正在提交…';
    try { await perform(); }
    catch (error) { notice.textContent = error.message; }
    finally { working = false; control.disabled = false; }
  }

  function paging(parent, current, more, change) {
    const area = element('div', '', 'a1-actions');
    if (current > 1) area.append(button('上一页', () => change(current - 1)));
    if (more) area.append(button('下一页', () => change(current + 1)));
    parent.append(area);
  }

  async function list() {
    refresh = list;
    filters.hidden = false;
    for (const control of tabs.children) control.setAttribute('aria-pressed', String(control.dataset.tab === tab));
    const params = new URLSearchParams({ tab, page, acceptance: scope.value });
    if (state.value) params.set('status', state.value);
    await read(() => api('?' + params), ({ items, hasMore }) => {
      if (!items.length) body.append(element('p', '暂无挑战'));
      for (const item of items) {
        body.append(button(item.title, () => void detail(item.id)),
          element('p', [labels[item.status], labels[item.kind], labels[item.metric]].join(' · ')));
      }
      paging(body, page, hasMore, (next) => { page = next; void list(); });
    });
  }

  async function detail(id) {
    refresh = () => detail(id);
    filters.hidden = true;
    await read(() => api('/' + id), ({ challenge: c, standings }) => {
      const leader = c.leaderId === account.user.id;
      body.append(button('返回挑战列表', () => void list()), element('h2', c.title),
        element('p', c.description), element('p', [labels[c.status], labels[c.kind], labels[c.metric],
          c.privateGroup ? '私人' : '公开', c.machineType ? '跑步机' : '不限器械'].join(' · ')),
        element('p', new Date(c.startsAt).toLocaleString() + ' — ' + new Date(c.endsAt).toLocaleString()));
      if (c.target) body.append(element('p', '目标 · ' + c.target + ' ' + labels[c.metric]));
      if (c.code) body.append(element('p', '私人通关码 · ' + c.code));
      const action = (label, perform, confirm) => {
        const control = button(label, () => {
          if (!confirm || window.confirm(confirm)) void write(control, perform);
        });
        return control;
      };
      const actions = element('div', '', 'a1-actions');
      if (!c.joined && !c.privateGroup && c.status !== 'finished') actions.append(action('加入挑战', async () => {
        await api('/' + id + '/membership', { method: 'POST' }); await detail(id);
      }));
      if (c.joined && !leader && c.status !== 'finished') actions.append(action('退出挑战', async () => {
        await api('/' + id + '/membership', { method: 'DELETE' }); await list();
      }, '退出当前挑战？'));
      if (leader) {
        if (c.status === 'coming') actions.append(button('编辑挑战', () => form(c)));
        if (c.status === 'coming' || standings.length === 1) actions.append(action('删除挑战', async () => {
          await api('/' + id, { method: 'DELETE' }); await list();
        }, '删除当前挑战？'));
      }
      body.append(actions);
      if (c.joined) {
        const own = standings.find(member => member.userId === account.user.id);
        if (own) body.append(element('p', '我的进度 · ' + own.score + (c.target ? ' / ' + c.target : '') + ' · 第 ' + own.rank + ' 名'));
        const ranks = element('ul');
        ranks.setAttribute('aria-label', '挑战排行');
        for (const member of standings) {
          const row = element('li', '第 ' + member.rank + ' 名 · ' + member.nickname + ' · ' + member.score + ' ');
          row.append(button('训练摘要', () => void workouts(id, member)));
          if (leader && member.userId !== c.leaderId && c.status !== 'finished') row.append(action('移出成员', async () => {
            await api('/' + id + '/members/' + member.userId, { method: 'DELETE' }); await detail(id);
          }, '移出 ' + member.nickname + '？'));
          ranks.append(row);
        }
        body.append(element('h3', '挑战排行'), ranks);
      }
    });
  }

  async function workouts(id, member, page = 1) {
    refresh = () => workouts(id, member, page);
    await read(() => api('/' + id + '/members/' + member.userId + '/workouts?page=' + page), ({ items, hasMore }) => {
      body.append(button('返回挑战详情', () => void detail(id)), element('h2', member.nickname + ' · 训练摘要'));
      if (!items.length) body.append(element('p', '暂无计分训练'));
      const sessions = element('ul');
      for (const item of items) sessions.append(element('li', new Date(item.endedAt).toLocaleString()
        + ' · ' + item.durationSec + ' 秒 · ' + item.distanceM + ' 米 · ' + item.calories + ' kcal'));
      body.append(sessions);
      paging(body, page, hasMore, (next) => void workouts(id, member, next));
    });
  }

  function form(existing) {
    ++version;
    filters.hidden = true;
    notice.textContent = '';
    body.replaceChildren();
    const editor = element('form');
    const title = element('input');
    const description = element('textarea');
    const goal = element('input');
    const starts = element('input');
    const ends = element('input');
    const kind = select({ goal: labels.goal, race: labels.race }, existing?.kind ?? 'goal');
    const metric = select({ duration: labels.duration, distance: labels.distance, calories: labels.calories, count: labels.count }, existing?.metric ?? 'distance');
    const machine = select({ treadmill: '跑步机', '': '不限器械' }, existing ? existing.machineType ?? '' : 'treadmill');
    const privacy = select({ false: '公开', true: '私人通关码' }, String(existing?.privateGroup ?? false));
    privacy.disabled = Boolean(existing);
    [starts, ends].forEach((input) => { input.type = 'datetime-local'; input.step = '1'; input.required = true; });
    const localTime = (value) => {
      const date = new Date(value);
      return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
    };
    starts.value = localTime(existing?.startsAt ?? Date.now() + 60000);
    ends.value = localTime(existing?.endsAt ?? Date.now() + 86400000);
    title.value = existing?.title ?? '';
    title.required = true;
    title.maxLength = 100;
    description.value = existing?.description ?? '';
    description.maxLength = 500;
    goal.type = 'number';
    goal.min = '1';
    goal.max = '1000000000';
    goal.value = existing?.target ?? '100';
    const goalField = field('目标值', goal);
    const updateGoal = () => { goalField.hidden = kind.value === 'race'; goal.disabled = goalField.hidden; goal.required = !goalField.hidden; };
    kind.addEventListener('change', updateGoal);
    updateGoal();
    const save = element('button', '保存挑战', 'btn');
    editor.append(field('挑战名称', title), field('简介', description), field('挑战类型', kind),
      field('计分指标', metric), goalField, field('适用器械', machine), field('公开性', privacy),
      field('开始时间（本地）', starts), field('结束时间（本地）', ends), save);
    editor.addEventListener('submit', (event) => {
      event.preventDefault();
      void write(save, async () => {
        const payload = {
          title: title.value, description: description.value, kind: kind.value, metric: metric.value,
          target: goal.disabled ? null : goal.valueAsNumber, machineType: machine.value || null,
          privateGroup: privacy.value === 'true', acceptance: existing?.acceptance ?? scope.value === 'true',
          startsAt: new Date(starts.value).toISOString(), endsAt: new Date(ends.value).toISOString(),
        };
        const result = await api(existing ? '/' + existing.id : '', { method: existing ? 'PUT' : 'POST', body: payload });
        await detail(result.id);
      });
    });
    body.append(button('取消编辑', () => existing ? void detail(existing.id) : void list()),
      element('h2', existing ? '编辑挑战' : '创建挑战'), editor);
    title.focus();
  }
  void list();
  return { root, dispose() { version++; root.replaceChildren(); } };
}

export function createTreadmillFeatures() {
  let account;
  let access;
  let workout;
  let challenges;
  let opened;
  let generation = 0;

  function show(view, panel, login, online) {
    opened = { view, panel, login };
    const current = ++generation;
    panel.replaceChildren();
    if (!account) {
      panel.append(element('h1', view === 'training' ? '训练闭环验收' : '挑战管理'),
        element('p', '请先用 Fitbest 手机端扫码登录。'), button('前往设备登录', login));
      return;
    }
    const message = status();
    message.textContent = '正在核对权限…';
    panel.append(message);
    void access.then((allowed) => {
      if (current !== generation || !message.isConnected) return;
      if (view === 'training') {
        if (!allowed) {
          message.textContent = '当前账号未启用 A1 训练验收。';
          return;
        }
        workout ??= workoutPanel(account);
        panel.replaceChildren(workout.root);
        void workout.sync();
      } else {
        challenges ??= challengePanel(account, allowed);
        panel.replaceChildren(challenges.root);
      }
    }).catch((error) => {
      if (current !== generation || !message.isConnected) return;
      message.textContent = online ? error.message : '网络已断开';
      panel.append(button('重新核对', () => {
        checkAccess();
        show(view, panel, login, online);
      }));
    });
  }

  function checkAccess() {
    access = account?.send('/a1-acceptance').then((result) => result.enabled);
    void access?.catch(() => {});
  }

  function setAccount(value) {
    workout?.dispose();
    challenges?.dispose();
    workout = challenges = null;
    account = value;
    checkAccess();
    if (opened) {
      const { view, panel, login } = opened;
      if (!value) login();
      else show(view, panel, login, true);
    }
    if (value) void access.then((allowed) => {
      if (allowed && value === account) {
        workout ??= workoutPanel(account);
        void workout.sync();
      }
    }).catch(() => {});
  }

  const sync = () => void workout?.sync();
  window.addEventListener('online', sync);
  return { show, setAccount, sync, close() { opened = null; generation++; }, dispose() {
    window.removeEventListener('online', sync);
    opened = null;
    setAccount(null);
  } };
}
