const vscode = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
const small = document.body.classList.contains('small');
const post = (action, extra = {}) => vscode.postMessage({ action, ...extra });
const logo = document.querySelector('.wordmark img').src;
const saved = vscode.getState() || {};
let state,
  tab = 'all',
  selected = saved.selected || null,
  mode = saved.mode || 'Plan',
  pickerKind,
  pickerItems = [],
  link = saved.link,
  pending,
  currentFile = true;
const attachments = new Set(saved.attachments || []);
const modes = {
  Plan: ['checklist', '确认方案后改动'],
  Agent: ['git-branch', '多 Agent 协作'],
  Ask: ['comment', '只读问答'],
};
const $prompt = $('prompt');
$prompt.value = saved.draft || '';
function remember() {
  vscode.setState({ draft: $prompt.value, selected, mode, attachments: [...attachments], link });
}
function el(tag, cls = '', value = '') {
  const item = document.createElement(tag);
  item.className = cls;
  item.textContent = value;
  return item;
}
function icon(name) {
  return el('i', 'i i-' + name);
}
function btn(label, onclick, glyph, cls = '') {
  const b = el('button', cls);
  b.title = label;
  b.setAttribute('aria-label', label);
  if (glyph) b.append(icon(glyph));
  if (cls !== 'icon') b.append(el('span', '', label));
  b.onclick = onclick;
  return b;
}
function brand() {
  const img = el('img');
  img.src = logo;
  img.alt = '';
  return img;
}
function firstLine(str) {
  return str.trim().split('\n')[0].slice(0, 80);
}
function isWaiting(t) {
  return ['待确认', '待审查'].includes(t.status);
}
function status(t) {
  return el('span', 'status ' + (isWaiting(t) ? 'wait' : t.error ? 'error' : t.busy ? 'busy' : ''), t.status);
}
function timeOf(task) {
  const when = new Date(task.created);
  return when.toDateString() === new Date().toDateString()
    ? when.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : when.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
}

let previewMode = 'Agent',
  boardOpen,
  pane = 'chat';
const openedPhases = new Map();
const diagramLayouts = {
  Agent: {
    positions: [
      [7, 50],
      [29, 26],
      [29, 74],
      [54, 50],
      [74, 50],
      [93, 50],
    ],
    edges: [
      [0, 1, 'M70 60H142 Q164 60 184 45 T226 30H290'],
      [0, 2, 'M70 60H142 Q164 60 184 75 T226 90H290'],
      [1, 3, 'M290 30H365 Q387 30 412 45 T463 60H540'],
      [2, 3, 'M290 90H365 Q387 90 412 75 T463 60H540'],
      [3, 4, 'M540 60H740'],
      [4, 5, 'M740 60H930'],
    ],
  },
  Plan: {
    positions: [
      [7, 50],
      [36, 50],
      [64, 50],
      [93, 50],
    ],
    edges: [
      [0, 1, 'M70 60H360'],
      [1, 2, 'M360 60H640'],
      [2, 3, 'M640 60H930'],
    ],
  },
  Ask: {
    positions: [
      [7, 50],
      [50, 50],
      [93, 50],
    ],
    edges: [
      [0, 1, 'M70 60H500'],
      [1, 2, 'M500 60H930'],
    ],
  },
};
function drawTrack(t, selectedPhase, onSelect) {
  const nodes = taskTrack(t);
  const layout = diagramLayouts[t.mode] || diagramLayouts.Plan;
  const box = el('div', 'track ' + t.mode + (t.id ? '' : ' demo'));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 1000 120');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  for (const [from, to, d] of layout.edges) {
    const path = document.createElementNS(svg.namespaceURI, 'path');
    path.setAttribute('d', d);
    if (nodes[to].state === 'later' || nodes[from].state === 'later') path.setAttribute('class', 'future');
    path.setAttribute('vector-effect', 'non-scaling-stroke');
    svg.append(path);
  }
  box.append(svg);
  nodes.forEach((n, i) => {
    const button = btn(n.title, () => onSelect(n), null, 'phase ' + n.key + ' ' + n.state);
    const [x, y] = layout.positions[i];
    button.style.left = x + '%';
    button.style.top = y + '%';
    button.prepend(el('b', 'point'));
    button.setAttribute('aria-pressed', String(selectedPhase === n.key));
    button.title = n.title + ' · ' + n.help;
    box.append(button);
  });
  return box;
}
function previewTrack(key) {
  const t = { mode: previewMode };
  const node = taskTrack(t).find((n) => n.key === key);
  $('route').replaceChildren(drawTrack(t, key, (n) => previewTrack(n.key)));
  $('routeNote').textContent =
    node?.help ||
    {
      Agent: '架构与测试并行分析，合并为一份可审查的方案。',
      Plan: '先制定方案，你确认后再生成改动。',
      Ask: '结合项目文件回答问题，不改动代码。',
    }[previewMode];
  $('useMode').onclick = () => post('template', { mode: previewMode });
  for (const b of document.querySelectorAll('[data-preview]')) {
    b.classList.toggle('selected', b.dataset.preview === previewMode);
    b.onclick = () => {
      previewMode = b.dataset.preview;
      previewTrack();
    };
  }
}
function start() {
  const list = $('recent');
  list.replaceChildren();
  const entries = state.recent || [];
  function add(label, glyph, action, note = '', detail = false) {
    const item = btn(label, action, glyph);
    if (note) item.append(el(detail ? 'small' : 'kbd', '', note));
    list.append(item);
  }
  if (state.project) {
    $('recentTitle').textContent = state.project;
    $('recentTitle').title = state.project;
    if (state.tasks.length) {
      for (const t of state.tasks.slice(0, 3))
        add(firstLine(t.title), modes[t.mode][0], () => post('showTask', { id: t.id }), t.status, true);
      add('全部任务', 'list-tree', () => post('home'), 'Ctrl+Alt+H');
    } else {
      add('查找文件', 'search', () => post('quickOpen'), 'Ctrl+P');
      add('项目知识库', 'book', () => post('pin'));
      add('源代码管理', 'source-control', () => post('git'));
      add('打开终端', 'terminal', () => post('terminal'), 'Ctrl+' + String.fromCharCode(96));
    }
  } else if (entries.length) {
    $('recentTitle').textContent = '最近项目';
    entries.forEach((item, index) => {
      add(item.name, 'folder', () => post('recentProject', { index }), item.display, true);
      list.lastElementChild.title = item.display + ' / ' + item.name;
    });
  } else {
    $('recentTitle').textContent = '工作台';
    add('命令面板…', 'terminal', () => post('commands'), 'Ctrl+Shift+P');
    add('开发助手', 'comment-discussion', () => post('chat'), 'Ctrl+Alt+I');
    add(state.model ? '切换模型…' : '连接模型…', 'server', () => post('connect'), state.model, true);
    add('设置', 'settings-gear', () => post('settings'), 'Ctrl+,');
  }
  if (!$('route').childElementCount) previewTrack();
}
function showBoard(visible) {
  $('landing').hidden = visible;
  $('board').hidden = !visible;
  if (visible && state) renderBoard();
}
function stageDetail(task, n) {
  const content = el('div', 'stageBody');
  if (n.key === 'request') content.append(el('p', 'requestText', task.title));
  else if (n.key === 'source') content.append(sources(task));
  else if (n.key === 'plan' || n.key === 'answer') {
    if (task.answer) content.append(answer(task.answer));
    if (task.sources?.length) content.append(sources(task));
  } else if (n.key === 'design' || n.key === 'test') {
    if (n.review) content.append(answer(n.review));
  } else if (n.key === 'diff') {
    if (task.files.length) content.append(patches(task));
  } else if (n.key === 'apply') {
    if (['已应用', '已撤销'].includes(task.status))
      content.append(
        el('div', 'summaryLine', task.status + ' · ' + task.files.length + ' 个文件'),
        patches(task),
      );
  }
  if (!content.childElementCount)
    content.append(el('p', 'hint', n.state === 'current' ? task.status + ' · ' + n.help : n.help));
  return content;
}
function taskStage(t) {
  const stages = taskTrack(t);
  const active = stages.find((n) => n.state === 'current' || n.state === 'stopped') || stages.at(-1);
  const key = openedPhases.get(t.id);
  const now = stages.find((n) => n.key === key) || active;
  const target = el('div', 'stage');
  function display(node) {
    target.replaceChildren(
      drawTrack(t, node.key, (n) => {
        openedPhases.set(t.id, n.key);
        display(n);
      }),
    );
    const header = el('div', 'stageHeader row');
    header.append(el('strong', '', node.title), el('div', 'grow'));
    if (node.key === 'diff' && t.files.length) {
      header.append(changeSummary(t));
    } else if (node.key !== active.key)
      header.append(
        btn(
          '返回当前步骤',
          () => {
            openedPhases.delete(t.id);
            display(active);
          },
          'arrow-right',
          'quiet',
        ),
      );
    target.append(header, stageDetail(t, node));
  }
  display(now);
  return target;
}
function renderBoard() {
  const list = $('list');
  $('total').textContent = state.tasks.length;
  $('count').textContent = state.tasks.filter((t) => t.busy || t.status === '排队中').length;
  $('pending').textContent = state.tasks.filter(isWaiting).length;
  const q = $('filter').value.trim().toLowerCase();
  const visible = state.tasks.filter(
    (t) =>
      (tab !== 'running' || t.busy || t.status === '排队中') &&
      (tab !== 'review' || isWaiting(t)) &&
      [t.title, ...t.files.map((f) => f.name)].some((s) => s.toLowerCase().includes(q)),
  );
  if (boardOpen !== null && !visible.some((t) => t.id === boardOpen))
    boardOpen = (visible.find(isWaiting) || visible[0])?.id;
  const expanded = [...list.querySelectorAll('details[open]')].map((d) => d.dataset.ref).filter(Boolean);
  list.replaceChildren();
  for (const task of visible) {
    const row = el('article', 'boardRow');
    const open = task.id === boardOpen;
    const title = btn(
      firstLine(task.title),
      () => {
        boardOpen = open ? null : task.id;
        renderBoard();
      },
      open ? 'chevron-down' : 'chevron-right',
      'taskTitle',
    );
    title.setAttribute('aria-expanded', String(open));
    title.querySelector('span').className = 'name';
    title.append(el('small', '', task.mode), el('time', '', timeOf(task)), status(task));
    row.append(title);
    if (open) {
      row.append(taskStage(task));
      if (task.error) row.append(el('div', 'error', task.error));
      row.append(actions(task));
    }
    list.append(row);
  }
  if (!visible.length) {
    const empty = el('div', 'blankState');
    empty.append(
      icon(state.tasks.length ? 'search' : 'list-tree'),
      el('h3', '', state.tasks.length ? '没有匹配的任务' : '还没有项目任务'),
      el(
        'p',
        'hint',
        state.tasks.length
          ? '请更换关键词或筛选条件。'
          : '新建任务后，可以在这里查看分析、确认方案和审查文件。',
      ),
    );
    if (!state.tasks.length) empty.append(btn('新建任务', () => post('newChat'), 'add'));
    list.append(empty);
  }
  list.querySelectorAll('details').forEach((d) => {
    if (expanded.includes(d.dataset.ref)) d.open = true;
  });
}

function changeSummary(t) {
  const stats = reviewStats(t.files);
  const row = el('div', 'numbers row');
  row.append(
    el(
      'span',
      '',
      t.status === '待审查' ? '选中 ' + stats.chosen + ' / ' + stats.count + ' 处' : stats.count + ' 处',
    ),
    el('span', 'added', '+' + stats.added),
    el('span', 'removed', '−' + stats.removed),
  );
  return row;
}
function patches(task) {
  const box = el('div', 'patches');
  task.files.forEach((file, index) => {
    const entry = el('div', 'patch');
    const changes = file.chunks,
      enabled = changes.filter((c) => !c.skip);
    const stats = reviewStats([file]);
    const review = task.status === '待审查';
    const open = () => post('diff', { id: task.id, index });
    const keep = (value, chunk) => post('choose', { id: task.id, index, chunk, keep: value });
    const row = el('div', 'row fileRow');
    if (review) {
      const check = el('input');
      check.type = 'checkbox';
      check.checked = enabled.length > 0;
      check.indeterminate = enabled.length > 0 && enabled.length < changes.length;
      check.title = '选择整个文件';
      check.setAttribute('aria-label', check.title + ' ' + file.name);
      check.onchange = () => keep(check.checked);
      row.append(check);
    }
    const fileLink = btn(file.name, open, file.created ? 'new-file' : 'diff', 'openDiff');
    fileLink.title = '对比文件 · ' + file.name;
    row.append(
      fileLink,
      el('span', 'delta added', '+' + stats.added),
      el('span', 'delta removed', '−' + stats.removed),
    );
    entry.append(row);
    if (review)
      for (const c of changes) {
        const chunk = el('div', 'hunk' + (c.skip ? ' skipped' : ''));
        const header = el('div', 'row');
        const check = el('input');
        check.type = 'checkbox';
        check.checked = !c.skip;
        check.title = '选择第 ' + c.line + ' 行的改动';
        check.setAttribute('aria-label', check.title);
        check.onchange = () => keep(check.checked, c.index);
        const locate = btn(
          '第 ' + c.line + ' 行',
          file.created ? open : () => post('inspect', { id: task.id, index, chunk: c.index }),
          null,
          'locate',
        );
        locate.title = file.created ? '对比新文件' : '定位到编辑器中审查';
        header.append(
          check,
          locate,
          el('span', 'delta added', '+' + c.added),
          el('span', 'delta removed', '−' + c.removed),
          el('div', 'grow'),
        );
        const details = el('details');
        details.dataset.ref = [task.id, index, c.index].join(':');
        const summary = el('summary');
        summary.title = '展开或折叠差异';
        summary.append(icon('chevron-down'), el('span', '', '差异'));
        details.append(summary);
        if (c.old) details.append(el('pre', 'removed', '− ' + c.old.trimEnd().replaceAll('\n', '\n− ')));
        if (c.text) details.append(el('pre', 'added', '+ ' + c.text.trimEnd().replaceAll('\n', '\n+ ')));
        if (c.truncated) details.append(btn('完整对比', open, 'diff'));
        chunk.append(header, details);
        entry.append(chunk);
      }
    box.append(entry);
  });
  return box;
}
function actions(task) {
  const area = el('div', 'controls');
  const add = (text, action, glyph, cls = '') =>
    area.append(
      btn(
        text,
        () => {
          if (action === 'approve' || action === 'retry') openedPhases.delete(task.id);
          post(action, { id: task.id });
        },
        glyph,
        cls,
      ),
    );
  if (task.busy || task.status === '排队中') add('取消', 'cancel', 'debug-stop');
  else {
    if (task.status === '待确认') add('批准方案并生成改动', 'approve', 'check', 'solid');
    if (task.status === '待审查') {
      if (reviewStats(task.files).chosen) add('应用选中改动', 'apply', 'check', 'solid');
      add('放弃提案', 'discard', 'close');
    }
    if (task.status === '已应用') {
      add('撤销改动', 'undo', 'history');
      add('运行验证', 'test', 'beaker');
      add('预览', 'preview', 'browser');
    }
    if (task.error || ['已中断', '已取消'].includes(task.status)) add('重试', 'retry', 'refresh');
    if (!small) add('继续对话', 'showTask', 'comment');
    if (small)
      area.append(
        btn(
          '调整要求',
          () => {
            setPane('chat');
            fill(task.title, task.mode);
          },
          'edit',
          'icon',
        ),
      );
    if (task.answer) add('派生任务', 'branch', 'git-branch', small ? 'icon' : '');
    if (!small) add('移除', 'remove', 'trash', 'icon');
  }
  return area;
}
function answer(text) {
  const div = el('div', 'answer');
  div.innerHTML = window.renderAnswer(text);
  return div;
}
function sources(t) {
  const links = el('details', 'sources');
  links.dataset.ref = t.id + '-sources';
  links.append(el('summary', '', '参考文件 · ' + (t.sources?.length || 0)));
  for (const name of t.sources || [])
    links.append(btn(name, () => post('source', { name, id: t.id }), 'file-code', 'refLink'));
  return links;
}
function message(t) {
  const area = el('article');
  area.dataset.id = t.id;
  const head = el('div', 'byline');
  head.append(brand(), el('strong', '', 'Caelum'), el('time', '', timeOf(t)), status(t));
  area.append(el('div', 'query', t.title), head);
  if (t.mode !== 'Ask') {
    const timeline = el('div', 'timeline');
    const focus = taskTrack(t).find((n) => ['current', 'stopped'].includes(n.state))?.key;
    const detail = el('div', 'traceDetail');
    function paint(node) {
      const key = node?.key;
      timeline.replaceChildren(
        drawTrack(t, key || focus, (n) => {
          if (n.key === 'diff' && t.files.length) {
            setPane('changes');
            return;
          }
          paint(n.key === key ? null : n);
        }),
      );
      detail.replaceChildren();
      if (node) detail.append(stageDetail(t, node));
    }
    paint();
    area.append(timeline, detail);
  }
  if (t.answer && (t.mode === 'Ask' || t.status === '待确认')) area.append(answer(t.answer));
  if (t.error) area.append(el('p', 'error', t.error));
  if (t.sources?.length) area.append(sources(t));
  if (t.files?.length) {
    const bar = btn(t.files.length + ' 个文件', () => setPane('changes'), 'diff', 'changeSummary');
    bar.append(changeSummary(t), icon('chevron-right'));
    area.append(bar, patches(t));
  }
  area.append(actions(t));
  return area;
}
function chooseReview(t) {
  selected = t.id;
  link = null;
  remember();
  renderChat(true);
  showTags();
  setPane('changes');
}
function setPane(name) {
  pane = name;
  for (const p of ['chat', 'changes', 'context']) $(p).hidden = p !== name;
  for (const button of document.querySelectorAll('[data-pane]')) {
    const active = button.dataset.pane === name;
    button.classList.toggle('selected', active);
    button.setAttribute('aria-pressed', String(active));
  }
  $('historyTitle').hidden = name !== 'chat' || !conversation().length;
  if (name !== 'chat') paintPane();
  hidePicker();
}
function paintPane() {
  const target = state.tasks.find((t) => t.id === selected);
  if (pane === 'context') {
    const view = $('context');
    view.replaceChildren();
    const top = el('div', 'row sideHeading');
    top.append(
      el('strong', '', '本次引用'),
      el('div', 'grow'),
      btn('添加', () => post('files'), 'add'),
    );
    view.append(top);
    const tags = [...$('tags').querySelectorAll('button')].filter((b) => b.title.startsWith('移除 '));
    if (!tags.length) view.append(el('p', 'hint', '输入 @ 可以搜索并引用项目文件。'));
    for (const tag of tags) {
      const row = btn(tag.title.slice(3), () => tag.click(), 'file-code', 'refLink');
      row.title = tag.title;
      row.append(icon('close'));
      view.append(row);
    }
    const pins = el('div', 'row sideHeading');
    pins.append(
      el('strong', '', '项目知识库'),
      el('div', 'grow'),
      btn('管理', () => post('pin'), 'settings-gear'),
    );
    view.append(pins);
    if (!state.notes.length) view.append(el('p', 'hint', '固定在这里的文件会优先提供给模型。'));
    for (const name of state.notes) view.append(btn(name, () => post('source', { name }), 'book', 'refLink'));
    if (target?.sources?.length) {
      view.append(el('strong', 'sideHeading', '上次使用的文件'));
      for (const name of target.sources)
        view.append(btn(name, () => post('source', { name, id: target.id }), 'file-code', 'refLink'));
    }
    view.append(el('p', 'hint privacy', '发送任务时，Caelum 也会根据需求自动匹配项目文件。'));
  } else if (pane === 'changes') {
    const view = $('changes');
    const expanded = [...view.querySelectorAll('details[open]')].map((d) => d.dataset.ref);
    view.replaceChildren();
    const eligible = state.tasks.filter((t) => t.status === '待审查');
    const current = target?.files.length ? target : eligible[0] || state.tasks.find((t) => t.files.length);
    if (!current) {
      const empty = el('div', 'blankState');
      empty.append(
        icon('diff'),
        el('h3', '', '暂无改动'),
        el('p', 'hint', '确认方案后，可以在这里逐项选择要应用的改动。'),
        btn('返回对话', () => setPane('chat'), 'comment'),
      );
      view.append(empty);
      return;
    }
    const open = btn(firstLine(current.title), () => chooseTask(current.id), 'comment', 'refLink');
    open.append(status(current));
    view.append(open, changeSummary(current), patches(current), actions(current));
    const others = state.tasks.filter((t) => t !== current && t.files.length);
    if (others.length) {
      view.append(el('strong', 'sideHeading', '其他改动'));
      for (const task of others) {
        const b = btn(firstLine(task.title), () => chooseReview(task), 'diff', 'refLink');
        b.append(status(task));
        view.append(b);
      }
    }
    view.querySelectorAll('details').forEach((d) => (d.open = expanded.includes(d.dataset.ref)));
  }
}
function conversation() {
  const result = [];
  let t = state.tasks.find((t) => t.id === selected);
  while (t && result.length < 30) {
    result.unshift(t);
    t = state.tasks.find((x) => x.id === t.parent);
  }
  return result;
}
function chooseTask(id) {
  if (!small) {
    post('showTask', { id });
    return;
  }
  selected = id || null;
  setPane('chat');
  link = null;
  hidePicker();
  renderChat(true);
  showTags();
  remember();
  $prompt.focus();
}
function renderChat(bottom = false) {
  const chain = conversation();
  const box = $('chat');
  const stay = box.scrollHeight - box.scrollTop - box.clientHeight < 55;
  $('title').textContent = chain.length ? firstLine(chain[0].title) : '新对话';
  $('historyTitle').hidden = !chain.length || pane !== 'chat';
  const count = state.tasks.filter((t) => t.status === '待审查').length;
  $('changeCount').textContent = count ? String(count) : '';
  const flow = $('flow');
  const expanded = [...flow.querySelectorAll('details[open]')].map((d) => d.dataset.ref);
  flow.replaceChildren();

  if (!chain.length) {
    const first = el('div', 'first');
    const list = el('div', 'suggestions');
    if (state.tasks.length) {
      list.append(el('h3', '', '最近对话'));
      const parents = new Set(state.tasks.map((t) => t.parent));
      for (const task of state.tasks.filter((t) => !parents.has(t.id)).slice(0, 5)) {
        const row = btn(firstLine(task.title), () => chooseTask(task.id), modes[task.mode][0]);
        row.append(isWaiting(task) || task.busy ? status(task) : el('time', '', timeOf(task)));
        list.append(row);
      }
    }
    const starters = state.project
      ? [
          [
            '了解项目结构',
            'list-tree',
            'Ask',
            '请简要说明这个项目的用途、入口文件和主要模块，列出值得先读的三个文件。',
          ],
          [
            '查找代码问题',
            'search',
            'Plan',
            '请检查当前文件中可能出错的地方，说明影响并提出可验证的修复方案。',
          ],
          [
            '为项目添加功能',
            'git-branch',
            'Agent',
            '我想为这个项目添加一个功能，请先分析现有实现。我的需求是 ',
          ],
        ]
      : [
          ['从零创建应用', 'new-file', 'Agent', '我想做一个应用，请帮我规划最重要的功能。我的想法是 '],
          ['制作一个网页', 'browser', 'Plan', '帮我做一个能在浏览器里预览的网页，主题是 '],
          ['整理项目文档', 'book', 'Plan', '请读一下这个项目，写一份第一次使用的人也能看懂的快速入门。'],
        ];
    list.append(el('h3', '', state.tasks.length ? '发起任务' : '开始对话'));
    for (const [name, glyph, m, sample] of starters) {
      const b = btn(name, () => fill(sample, m), glyph);
      b.append(el('small', '', m));
      list.append(b);
    }
    const tips = el('div', 'shortcuts');
    tips.append(el('h3', '', '编辑器快捷键'));
    for (const [label, key] of [
      ['行内编辑', 'Ctrl+I'],
      ['选区加入对话', 'Ctrl+L'],
      ['引用项目文件', '@'],
      ['搜索技能', '/'],
    ]) {
      const row = el('div', 'row');
      row.append(el('span', '', label), el('div', 'grow'), el('kbd', '', key));
      tips.append(row);
    }
    first.append(list);
    if (!state.tasks.length) first.append(tips);
    flow.append(first);
  } else {
    for (const t of chain) flow.append(message(t));
    flow.querySelectorAll('details').forEach((d) => (d.open = expanded.includes(d.dataset.ref)));
  }
  $('queue').replaceChildren();
  for (const t of chain.filter((t) => t.status === '排队中')) {
    const row = el('div', 'row');
    row.append(
      icon('history'),
      el('span', '', '排队中 · ' + t.title),
      btn('取消排队', () => post('cancel', { id: t.id }), 'close', 'icon'),
    );
    $('queue').append(row);
  }
  $('tasksLabel').textContent =
    '任务' + (state.tasks.some((t) => t.busy) ? ' ' + state.tasks.filter((t) => t.busy).length : '');
  if (bottom || stay) box.scrollTop = chain.length ? box.scrollHeight : 0;
}
function showTags() {
  const tags = $('tags');
  tags.replaceChildren();
  function tag(label, remove, glyph) {
    const b = btn(label, remove, glyph, 'chip');
    b.title = '移除 ' + label;
    b.append(icon('close'));
    tags.append(b);
  }
  if (link)
    tag(
      link.name + ':' + link.start + (link.start !== link.end ? '–' + link.end : ''),
      () => {
        link = null;
        showTags();
        remember();
      },
      'list-selection',
    );
  if (
    currentFile &&
    state.active &&
    !link &&
    !attachments.has(state.active) &&
    !state.notes.includes(state.active)
  )
    tag(
      state.active.split('/').pop(),
      () => {
        currentFile = false;
        showTags();
      },
      'file-code',
    );
  for (const name of attachments)
    tag(
      name,
      () => {
        attachments.delete(name);
        showTags();
        remember();
      },
      'file-code',
    );
  if (state.notes.length)
    tags.append(btn('知识库 · ' + state.notes.length, () => post('pin'), 'book', 'chip'));
  if (state.project && !state.trusted)
    tags.append(btn('管理项目权限', () => post('trust'), 'settings-gear', 'chip'));
  paintPane();
}
function fill(text, nextMode = mode) {
  $prompt.value = text;
  setPane('chat');
  setMode(nextMode);
  hidePicker();
  $prompt.focus();
  remember();
}
function setMode(name) {
  mode = name;
  $('mode').textContent = name;
  $('modeIcon').className = 'i i-' + modes[name][0];
  $('modes').title = modes[name][1];
  remember();
}
function hidePicker() {
  $('picker').hidden = true;
  pickerKind = '';
}
function picker(name, heading, items, searchable = false, top = false) {
  if (pickerKind === name) return hidePicker();
  pickerKind = name;
  pickerItems = items;
  $('picker').hidden = false;
  $('picker').classList.toggle('top', top);
  $('pickerTitle').textContent = heading;
  $('search').hidden = !searchable;
  $('search').value = '';
  choices();
  if (searchable) $('search').focus();
  else $('choices').querySelector('button')?.focus();
}
function choices() {
  const list = $('choices');
  list.replaceChildren();
  let group;
  for (const item of pickerItems) {
    if (!item.label.toLowerCase().includes($('search').value.toLowerCase())) continue;
    if (item.group && group !== item.group) {
      group = item.group;
      list.append(el('label', 'sectionLabel', group));
    }
    const b = btn(
      item.label,
      () => {
        hidePicker();
        item.run();
      },
      item.icon,
    );
    if (item.detail) b.append(el('small', '', item.detail));
    list.append(b);
  }
  if (!list.childElementCount) list.append(el('p', 'hint', '没有匹配项'));
}
function toActions(items) {
  return items.map(([label, glyph, action]) => ({ label, icon: glyph, run: () => post(action) }));
}
function library() {
  const names = {
    core: '项目与架构',
    features: '界面与应用',
    io: '数据与接口',
    model: '模型与 AI',
    quality: '审查与测试',
  };
  const items = state.skills.map((s) => ({
    group: names[s.author.split('-')[1]],
    label: s.title,
    icon: 'file-code',
    run: () => fill(s.prompt),
  }));
  items.sort((a, b) => a.group.localeCompare(b.group, 'zh-CN'));
  picker('skills', '技能库 · ' + items.length, items, true);
}
function history() {
  picker(
    'history',
    '对话历史',
    state.tasks.map((t) => ({
      label: firstLine(t.title),
      detail: timeOf(t),
      icon: t.busy ? 'sync' : 'comment',
      run: () => chooseTask(t.id),
    })),
    true,
    true,
  );
}
function send() {
  const text = $prompt.value.trim();
  if (!text || pending) return;
  if (!state.project) return post('openDraft', { title: text, mode });
  if (!state.trusted) return post('trust');
  pending = { request: crypto.randomUUID(), text: $prompt.value, parent: selected };
  post('new', {
    title: text,
    mode,
    parent: selected,
    request: pending.request,
    refs: [...attachments],
    selection: link,
    active: currentFile && !link ? state.active : '',
  });
}
function incoming(event) {
  const data = event.data;
  if (data.event === 'compose') {
    setPane('chat');
    if (!data.append) chooseTask(data.id);
    if (data.fresh) {
      attachments.clear();
      fill('', data.mode || 'Plan');
    }
    if (data.selection) link = data.selection;
    if (data.text)
      fill(data.append && $prompt.value ? $prompt.value + '\n' + data.text : data.text, data.mode || mode);
    showTags();
    remember();
    $prompt.focus();
    return;
  }
  if (data.event === 'page') {
    showBoard(data.board);
    return;
  }
  if (data.event === 'submitted') {
    if (data.request === pending?.request) {
      const sent = pending;
      pending = null;
      if (data.id && selected === sent.parent) {
        if ($prompt.value === sent.text) $prompt.value = '';
        attachments.clear();
        link = null;
        currentFile = true;
        chooseTask(data.id);
      }
    }
    return;
  }
  if (data.event === 'files') {
    picker(
      'files',
      '引用项目文件',
      data.files.map((name) => ({
        label: name,
        icon: 'file-code',
        run: () => {
          attachments.add(name);
          showTags();
          remember();
          $prompt.focus();
        },
      })),
      true,
    );
    return;
  }
  if (!data.tasks) return;
  const previous = state;
  state = data;
  if (!small) {
    start();
    showBoard(previous ? !$('board').hidden : data.board);
    return;
  }
  if (previous?.active !== state.active) currentFile = true;
  $('modelName').textContent = state.model || '连接模型';
  $('model').title = state.model || '连接模型';
  if (!previous || previous.revision !== state.revision) renderChat(!previous);
  if (!state.project) {
    $('go').title = '选择项目文件夹并继续编辑';
    $prompt.placeholder = '描述想做的事，下一步选择文件夹';
  }
  showTags();
}
$('history').onclick = $('historyTitle').onclick = history;
$('boardLink').onclick = () => post('home');
$('backHome').onclick = () => post('welcome');
$('library').onclick = library;
$('modes').onclick = () =>
  picker(
    'modes',
    '工作模式',
    Object.entries(modes).map(([name, [glyph, detail]]) => ({
      icon: glyph,
      label: name,
      detail,
      run: () => {
        setMode(name);
        $prompt.focus();
      },
    })),
  );
$('more').onclick = () =>
  picker(
    'tools',
    '工具',
    toActions([
      ['任务中心', 'list-tree', 'home'],
      ['项目知识库', 'book', 'pin'],
      ['连接模型', 'settings-gear', 'connect'],
      ['查看源代码管理', 'source-control', 'git'],
      ['打开终端', 'terminal', 'terminal'],
      ['运行项目任务', 'play', 'test'],
      ['网页预览', 'browser', 'preview'],
      ['起始页', 'window', 'welcome'],
    ]),
    false,
    true,
  );
$('computer').onclick = () =>
  picker(
    'desktop',
    '电脑操控',
    toActions([
      ['录制示范', 'record', 'record'],
      ['编辑步骤与源码', 'edit', 'editSkill'],
      ['回放技能', 'play', 'replay'],
    ]),
  );
$('add').onclick = () =>
  picker(
    'context',
    '添加上下文',
    toActions([
      ['引用文件', 'file-code', 'files'],
      ['添加当前选区', 'list-selection', 'selection'],
      ['管理项目知识库', 'book', 'pin'],
    ]),
  );
$('clear').onclick = () => {
  attachments.clear();
  currentFile = true;
  chooseTask(null);
  fill('', 'Plan');
  showTags();
};
$('search').oninput = choices;
$('filter').oninput = renderBoard;
document.querySelectorAll('[data-pane]').forEach((b) => (b.onclick = () => setPane(b.dataset.pane)));
$('close').onclick = hidePicker;
$('go').onclick = send;
$prompt.oninput = remember;
$prompt.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    send();
  }
  if (
    (e.key === '@' || e.key === '/') &&
    /(^|\s)$/.test($prompt.value.slice(0, $prompt.selectionStart)) &&
    !e.ctrlKey
  ) {
    e.preventDefault();
    if (e.key === '@') post('files');
    else library();
  }
};
document.addEventListener('keydown', (e) => {
  if ($('picker').hidden) return;
  if (e.key === 'Escape') {
    hidePicker();
    $prompt.focus();
    return;
  }
  const options = [...$('choices').querySelectorAll('button')];
  if (e.key === 'Enter' && e.target === $('search')) options[0]?.click();
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    options[
      (options.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + options.length) %
        options.length
    ]?.focus();
  }
});
document.addEventListener('pointerdown', (e) => {
  if (!e.target.closest('#picker,button')) hidePicker();
});
document.querySelectorAll('[data-action]').forEach((b) => (b.onclick = () => post(b.dataset.action)));
document.querySelectorAll('[data-tab]').forEach(
  (b) =>
    (b.onclick = () => {
      tab = b.dataset.tab;
      boardOpen = undefined;
      document.querySelectorAll('[data-tab]').forEach((a) => a.classList.toggle('selected', a === b));
      renderBoard();
    }),
);
window.addEventListener('message', incoming);
setMode(mode);
post('ready');
