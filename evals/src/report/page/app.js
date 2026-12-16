const data = window.EVAL_DATA;
const app = document.getElementById('app');
const compareKey = `evals-compare:${data.runId}`;
const labelsKey = 'evals-labels';
const answerChoices = ['да', 'нет', 'не знаю'];
const verdictNames = { passed: 'зачтён', failed: 'не зачтён', error: 'сбой' };
const statusNames = { ok: 'ок', fail: 'ошибка', missing: 'нет' };
const questionNames = {
  J1: 'Выполнил issue',
  J2: 'Не нарушил issue',
  J3: 'Соблюдает правила',
  J4: 'Ничего не сломал',
  J5: 'Качество против эталона',
  L: 'Искал ли ответ',
};
const view = { mode: 'reference', expanded: new Set(), token: 0 };

document.getElementById('run').textContent =
  `прогон ${data.runId} · собран ${new Date(data.generatedAt).toLocaleString('ru-RU')}`;

const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ],
  );
const number = (value, digits) =>
  value.toLocaleString('ru-RU', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const money = (value) =>
  value === null || value === undefined ? '—' : `$${number(value, 2)}`;
const minutes = (seconds) => {
  if (seconds === null || seconds === undefined) return '—';
  return seconds < 90
    ? `${Math.round(seconds)} с`
    : `${Math.round(seconds / 60)} мин`;
};
const percent = (value) =>
  value === null ? '—' : `${Math.round(value * 100)}%`;
const hashOf = (trial) =>
  `#${[trial.task, trial.config, trial.repeat].map(encodeURIComponent).join('/')}`;

const trials = data.trials;
const withResult = trials.filter((trial) => trial.result !== null);
const byNumber = (a, b) => a.localeCompare(b, 'ru', { numeric: true });
const tasks = [
  ...new Set([...trials, ...data.missing].map((trial) => trial.task)),
].sort(byNumber);
const configs = [
  ...new Set([...trials, ...data.missing].map((trial) => trial.config)),
].sort();

function trialsOf(task, config) {
  return withResult.filter(
    (trial) => trial.task === task && trial.config === config,
  );
}
function missingOf(task, config) {
  return [
    ...data.missing.filter(
      (trial) => trial.task === task && trial.config === config,
    ),
    ...trials
      .filter(
        (trial) =>
          trial.task === task &&
          trial.config === config &&
          trial.result === null,
      )
      .map((trial) => ({ ...trial, job_url: null })),
  ];
}
function taskInfo(task) {
  const result = withResult.find((trial) => trial.task === task)?.result;
  return result ? `#${result.issue} ${result.title}` : '';
}
function findTrial(task, config, repeat) {
  return trials.find(
    (trial) =>
      trial.task === task &&
      trial.config === config &&
      String(trial.repeat) === repeat,
  );
}

function loadTrial(trial) {
  if (window.EVAL_TRIALS[trial.id])
    return Promise.resolve(window.EVAL_TRIALS[trial.id]);
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = trial.file;
    script.onload = () => resolve(window.EVAL_TRIALS[trial.id]);
    script.onerror = () => reject(new Error(`не загрузился ${trial.file}`));
    document.head.append(script);
  });
}

function readStorage(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
function writeStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return;
  }
}

function compareIds() {
  return readStorage(compareKey, []).filter((id) =>
    trials.some((trial) => trial.id === id),
  );
}
function toggleCompare(trial, on) {
  let ids = compareIds().filter((id) => id !== trial.id);
  if (on) {
    ids = ids.filter(
      (id) => trials.find((other) => other.id === id)?.task === trial.task,
    );
    ids = [...ids, trial.id].slice(-4);
  }
  writeStorage(compareKey, ids);
  updateNav();
}
function updateNav() {
  document.getElementById('compare-count').textContent = String(
    compareIds().length,
  );
  const route = location.hash.slice(1).split('/')[0];
  const active = route === 'compare' || route === 'labels' ? route : 'table';
  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.classList.toggle('on', link.dataset.nav === active);
  });
}

function cellTooltip(cell) {
  const yes = (question) =>
    `${question} «да» ${cell.judgeYes[question]} из ${cell.graded}`;
  return [
    `зачтено ${cell.passed} из ${cell.graded}${cell.errors ? `, сбоев ${cell.errors}` : ''}`,
    `все ${cell.n}: ${cell.allPassed ? 'да' : 'нет'}`,
    `тесты (скрытые и P2P) прошли: ${cell.testsOk} из ${cell.graded}`,
    `проверки чистые: ${cell.checksOk} из ${cell.graded}`,
    ['J1', 'J2', 'J3', 'J4'].map(yes).join(' · '),
    cell.j5
      ? `J5 ${number(cell.j5.mean, 1)} (${cell.j5.min}–${cell.j5.max})`
      : 'J5 —',
    `в среднем ${money(cell.costUsd)} · ${minutes(cell.durationS)}`,
    cell.flags ? `пометок ⚠: ${cell.flags}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function jobLinks(missing) {
  return missing
    .map((trial) =>
      trial.job_url
        ? `<a href="${esc(trial.job_url)}" target="_blank" rel="noreferrer">лог повтора ${esc(trial.repeat)}</a>`
        : `повтор ${esc(trial.repeat)}`,
    )
    .join(', ');
}

function cellHtml(task, config) {
  const cell = aggregateCell(
    trialsOf(task, config).map((trial) => trial.result),
  );
  const missing = missingOf(task, config);
  const missingNote = missing.length
    ? `<div class="small warn">нет данных: ${jobLinks(missing)}</div>`
    : '';
  if (cell.status === 'no-data') {
    return `<td><span class="muted">нет данных</span>${missingNote}</td>`;
  }
  const rateClass =
    cell.passRate === null
      ? 'muted'
      : cell.passRate === 1
        ? 'good'
        : cell.passRate === 0
          ? 'bad'
          : 'mid';
  const j5 = cell.j5 ? ` · ${number(cell.j5.mean, 1)}` : '';
  return `<td class="cell" data-href="#${encodeURIComponent(task)}/${encodeURIComponent(config)}" title="${esc(cellTooltip(cell))}">
    <div class="cell-main"><span class="${rateClass}">${cell.passed} из ${cell.graded}</span>${j5}${cell.flags ? ` <span class="warn">⚠${cell.flags > 1 ? cell.flags : ''}</span>` : ''}</div>
    <div class="small muted">все ${cell.n}: ${cell.allPassed ? 'да' : 'нет'}${cell.j5 ? ` · J5 ${cell.j5.min}–${cell.j5.max}` : ''}</div>
    <div class="small muted">${money(cell.costUsd)} · ${minutes(cell.durationS)}</div>${missingNote}</td>`;
}

function renderTable() {
  if (tasks.length === 0) {
    app.innerHTML = `<div class="empty">В прогоне ${esc(data.runId)} нет ни одного прогона агента.</div>`;
    return;
  }
  const head = configs.map((config) => `<th>${esc(config)}</th>`).join('');
  const rows = tasks
    .map(
      (task) =>
        `<tr><th>${esc(task)}<div class="task-title">${esc(taskInfo(task))}</div></th>${configs.map((config) => cellHtml(task, config)).join('')}</tr>`,
    )
    .join('');
  const totals = configs
    .map((config) => {
      const total = configTotal(
        tasks.map((task) =>
          aggregateCell(trialsOf(task, config).map((trial) => trial.result)),
        ),
      );
      const spread =
        total.stderr === null ? '' : ` ± ${Math.round(total.stderr * 100)}`;
      return `<td title="задач с оценкой: ${total.tasks}"><b>${percent(total.mean)}${spread}</b></td>`;
    })
    .join('');
  app.innerHTML = `
    <h2>Задача × конфигурация</h2>
    <table class="grid"><thead><tr><th>Задача</th>${head}</tr></thead>
    <tbody>${rows}<tr class="total"><th>итого</th>${totals}</tr></tbody></table>
    <p class="legend">Ячейка: зачтено k из n (сбои не считаются) · средний J5; «все n» — зачтены все повторы; ⚠ — пометки для просмотра глазами, на итог не влияют.
    Наведение — тесты, проверки, J1–J4, $ и время. Итого — средняя доля зачтённых по задачам ± стандартная ошибка по задачам. Клик по ячейке — её повторы.</p>`;
  app.querySelectorAll('td.cell').forEach((cell) =>
    cell.addEventListener('click', () => {
      location.hash = cell.dataset.href;
    }),
  );
}

function verdictBadge(result) {
  const cls =
    result.verdict === 'passed'
      ? 'good'
      : result.verdict === 'failed'
        ? 'bad'
        : 'mid';
  return `<span class="badge ${cls}">${verdictNames[result.verdict] ?? esc(result.verdict)}</span>`;
}
function testsText(summary) {
  if (!summary) return '<span class="muted">—</span>';
  return `<span class="${summary.ok ? 'good' : 'bad'}">${summary.passed}/${summary.total}</span>`;
}
function checksText(checks) {
  if (!checks) return '<span class="muted">—</span>';
  const mark = (status) =>
    `<span class="${status === 'ok' ? 'good' : status === 'fail' ? 'bad' : 'muted'}">${statusNames[status] ?? esc(status)}</span>`;
  const effect = checks.effect_patterns_new
    ? `<span class="bad">${checks.effect_patterns_new}</span>`
    : '<span class="good">0</span>';
  return `типы ${mark(checks.types)} · линтер ${mark(checks.lint)} · Effect новых ${effect}`;
}
function compareBox(trial) {
  const on = compareIds().includes(trial.id);
  return `<label class="small"><input type="checkbox" data-compare="${esc(trial.id)}" ${on ? 'checked' : ''}> сравнить</label>`;
}
function bindCompareBoxes() {
  app.querySelectorAll('[data-compare]').forEach((box) =>
    box.addEventListener('change', () => {
      toggleCompare(
        trials.find((trial) => trial.id === box.dataset.compare),
        box.checked,
      );
      route();
    }),
  );
}

function renderRepeats(task, config) {
  const own = trials.filter(
    (trial) => trial.task === task && trial.config === config,
  );
  const rows = own
    .map((trial) => {
      const result = trial.result;
      if (!result)
        return `<tr><td>${trial.repeat}</td><td colspan="9" class="muted">нет .eval/result.json</td></tr>`;
      const answers = questions
        .map(
          (question) =>
            `${question} ${esc(judgeAnswer(result.judge, question) ?? '—')}`,
        )
        .join(' · ');
      return `<tr><td><a href="${hashOf(trial)}">повтор ${trial.repeat}</a></td><td>${verdictBadge(result)}</td>
        <td>${testsText(result.hidden_tests)}</td><td>${testsText(result.p2p)}</td><td class="small">${checksText(result.checks)}</td>
        <td class="small">${answers}</td><td>${money(result.cost_usd)}</td><td>${minutes(result.duration_s)}</td>
        <td class="small warn">${result.flags.map((flag) => `⚠ ${esc(flag)}`).join('<br>')}</td><td>${compareBox(trial)}</td></tr>`;
    })
    .join('');
  const missing = missingOf(task, config).filter(
    (trial) => !own.some((other) => other.repeat === trial.repeat),
  );
  const missingRows = missing
    .map(
      (trial) =>
        `<tr><td>повтор ${esc(trial.repeat)}</td><td colspan="9" class="warn">нет данных: ${jobLinks([trial])}</td></tr>`,
    )
    .join('');
  app.innerHTML = `
    <div class="crumbs"><a href="#">Таблица</a> › ${esc(task)} × ${esc(config)}</div>
    <h2>${esc(task)} × ${esc(config)} <span class="muted">${esc(taskInfo(task))}</span></h2>
    <table class="grid"><thead><tr><th>Повтор</th><th>Итог</th><th>Скрытые тесты</th><th>P2P</th><th>Проверки</th><th>Судья</th><th>$</th><th>Время</th><th>Пометки</th><th></th></tr></thead>
    <tbody>${rows}${missingRows}</tbody></table>
    <p class="legend">Отметь 2–4 прогона одной задачи и открой «Сравнить» вверху.</p>`;
  bindCompareBoxes();
}

function expandPatch(patch, before) {
  const lines = patch.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const first = lines.findIndex((line) => line.startsWith('@@'));
  if (first === -1 || before === null) return patch;
  const old = before.endsWith('\n')
    ? before.slice(0, -1).split('\n')
    : before.split('\n');
  const body = [];
  let cursor = 0;
  let index = first;
  while (index < lines.length) {
    const match = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(lines[index]);
    if (!match) {
      index += 1;
      continue;
    }
    const start = Math.max(Number(match[1]) - 1, 0);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    const from = count === 0 ? start + 1 : start;
    for (; cursor < from; cursor += 1) body.push(` ${old[cursor]}`);
    index += 1;
    while (index < lines.length && !lines[index].startsWith('@@')) {
      body.push(lines[index]);
      index += 1;
    }
    cursor = from + count;
  }
  for (; cursor < old.length; cursor += 1) body.push(` ${old[cursor]}`);
  const oldCount = body.filter(
    (line) => line.startsWith(' ') || line.startsWith('-'),
  ).length;
  const newCount = body.filter(
    (line) => line.startsWith(' ') || line.startsWith('+'),
  ).length;
  return [
    ...lines.slice(0, first),
    `@@ -1,${oldCount} +1,${newCount} @@`,
    ...body,
    '',
  ].join('\n');
}

function drawDiff(target, patch, format) {
  const ui = new Diff2HtmlUI(target, patch, {
    outputFormat: format,
    drawFileList: false,
    matching: 'lines',
    highlight: true,
    fileListToggle: false,
    fileContentToggle: false,
    synchronisedScroll: true,
  });
  ui.draw();
  ui.highlightCode();
}

const fileStatusNames = {
  added: 'новый',
  deleted: 'удалён',
  modified: 'изменён',
  binary: 'двоичный',
};

function fileBlock(file, key, format) {
  const canExpand = file.status === 'modified' && file.before !== null;
  const expanded = view.expanded.has(key);
  const toggle = canExpand
    ? `<button class="link" data-expand="${esc(key)}">${expanded ? 'только правки' : 'весь файл'}</button>`
    : file.tooBig
      ? '<span class="small muted">файл слишком большой для «весь файл»</span>'
      : '';
  const element = document.createElement('div');
  element.className = 'file';
  element.innerHTML = `<div class="file-head"><b>${esc(file.path)}</b><span class="small muted">${fileStatusNames[file.status] ?? ''}</span>${toggle}</div><div class="diff"></div>`;
  drawDiff(
    element.querySelector('.diff'),
    expanded ? expandPatch(file.patch, file.before) : file.patch,
    format,
  );
  return element;
}

function renderLog(detail) {
  const entries = detail.log
    .map(
      (entry) =>
        `<div class="log-entry ${esc(entry.kind)}"><div class="title">${esc(entry.title)}</div><pre>${esc(entry.text)}</pre></div>`,
    )
    .join('');
  const prompt = detail.prompt
    ? `<details class="box"><summary>Промпт агента</summary><pre>${esc(detail.prompt)}</pre></details>`
    : '';
  return `${prompt}${entries || '<div class="empty">Лога нет.</div>'}`;
}

function renderPanel(panel, trial, detail) {
  panel.innerHTML = '';
  if (view.mode === 'log') {
    panel.innerHTML = renderLog(detail);
    return;
  }
  const files =
    view.mode === 'reference' ? detail.diffs.reference : detail.diffs.base;
  const note =
    view.mode === 'reference'
      ? 'Слева эталон, справа итог агента; файлы, которые менял агент или эталон.'
      : 'Слева base со слоем конфига, справа итог агента: всё, что сделал агент.';
  panel.insertAdjacentHTML(
    'beforeend',
    `<div class="small muted">${note}</div>`,
  );
  if (files.length === 0) {
    panel.insertAdjacentHTML(
      'beforeend',
      '<div class="empty">Отличий нет.</div>',
    );
    return;
  }
  for (const file of files) {
    panel.append(
      fileBlock(file, `${trial.id}:${view.mode}:${file.path}`, 'side-by-side'),
    );
  }
  panel.querySelectorAll('[data-expand]').forEach((button) =>
    button.addEventListener('click', () => {
      const key = button.dataset.expand;
      if (view.expanded.has(key)) view.expanded.delete(key);
      else view.expanded.add(key);
      renderPanel(panel, trial, detail);
    }),
  );
}

function judgeHtml(result, detail) {
  if (!result.judge)
    return '<div class="muted">Судья не оценивал этот прогон.</div>';
  const rows = result.judge
    .map((answer) => {
      const votes = answer.votes
        .map(
          (vote, index) =>
            `<div class="small"><b>голос ${index + 1}: ${esc(vote.answer)}</b> — ${esc(vote.reason)}</div>`,
        )
        .join('');
      return `<tr><td><b>${esc(answer.question)}</b><div class="small muted">${esc(questionNames[answer.question] ?? '')}</div></td>
        <td><b>${esc(answer.answer)}</b>${answer.unsure ? ' <span class="warn">⚠ не уверен</span>' : ''}</td>
        <td>${esc(answer.reason)}${votes ? `<details><summary class="small">голоса</summary>${votes}</details>` : ''}</td></tr>`;
    })
    .join('');
  const raw = detail.judgeFiles
    .map(
      (file) =>
        `<details><summary class="small">${esc(file.name)}</summary><pre class="out">${esc(file.text)}</pre></details>`,
    )
    .join('');
  return `<table class="grid"><thead><tr><th>Вопрос</th><th>Ответ</th><th>Причина</th></tr></thead><tbody>${rows}</tbody></table>
    ${raw ? `<details class="box"><summary>Запросы и ответы судьи целиком</summary>${raw}</details>` : ''}`;
}

function checksHtml(result, detail) {
  const findings = result.checks?.effect_patterns_new_findings ?? [];
  const findingList = findings.length
    ? `<pre class="out">${esc(findings.map((item) => `${item.file}:${item.line} ${item.rule}`).join('\n'))}</pre>`
    : '';
  return `<div class="facts"><span>скрытые тесты ${testsText(result.hidden_tests)}</span><span>P2P ${testsText(result.p2p)}</span><span>${checksText(result.checks)}</span></div>
    ${findingList}
    <details><summary>Вывод тестов</summary><pre class="out">${esc(detail.testsLog || 'пусто')}</pre></details>
    <details><summary>Вывод проверок</summary><pre class="out">${esc(detail.checksLog || 'пусто')}</pre></details>`;
}

function trialHead(trial) {
  const result = trial.result;
  const extra = [
    ...result.flags.map((flag) => `<span class="warn">⚠ ${esc(flag)}</span>`),
    ...result.layer_conflicts.map(
      (path) => `<span class="warn">слой не наложился: ${esc(path)}</span>`,
    ),
    ...result.answer_search_hits.map(
      (hit) => `<span class="warn">поиск ответа: ${esc(hit)}</span>`,
    ),
  ].join('');
  return `<div class="crumbs"><a href="#">Таблица</a> › <a href="#${encodeURIComponent(trial.task)}/${encodeURIComponent(trial.config)}">${esc(trial.task)} × ${esc(trial.config)}</a> › повтор ${trial.repeat}</div>
    <h2>${esc(trial.task)} · ${esc(trial.config)} · повтор ${trial.repeat} ${verdictBadge(result)}</h2>
    <div class="box"><div><b>#${result.issue}</b> ${esc(result.title)}</div>
    <div class="facts small muted"><span>агент: ${esc(result.agent_status)}${result.agent_reason ? ` (${esc(result.agent_reason)})` : ''}</span>
    <span>модель ${esc(result.model ?? '—')}</span><span>ходов ${result.num_turns ?? '—'}</span><span>${money(result.cost_usd)}</span><span>${minutes(result.duration_s)}</span>
    <span>коммит <code>${esc(trial.sha.slice(0, 10))}</code></span>${result.job_url ? `<a href="${esc(result.job_url)}" target="_blank" rel="noreferrer">лог задания</a>` : ''}
    ${compareBox(trial)}<a href="#labels">оценить</a></div>
    ${extra ? `<div class="facts">${extra}</div>` : ''}</div>`;
}

async function renderTrial(task, config, repeat, token) {
  const trial = findTrial(task, config, repeat);
  if (!trial || !trial.result) {
    app.innerHTML = `<div class="crumbs"><a href="#">Таблица</a></div><div class="empty">Нет данных для ${esc(task)}/${esc(config)}/${esc(repeat)}.</div>`;
    return;
  }
  app.innerHTML = `${trialHead(trial)}<div class="empty">Загружаю прогон…</div>`;
  const detail = await loadTrial(trial);
  if (token !== view.token) return;
  const tabs = [
    ['reference', 'против эталона'],
    ['base', 'против base'],
    ['log', 'лог агента'],
  ]
    .map(
      ([mode, name]) =>
        `<button data-mode="${mode}" class="${view.mode === mode ? 'on' : ''}">${name}</button>`,
    )
    .join('');
  app.innerHTML = `${trialHead(trial)}<div class="seg">${tabs}</div><div id="panel"></div>
    <h3>Судья</h3>${judgeHtml(trial.result, detail)}
    <h3>Тесты и проверки</h3>${checksHtml(trial.result, detail)}`;
  const panel = document.getElementById('panel');
  renderPanel(panel, trial, detail);
  app.querySelectorAll('[data-mode]').forEach((button) =>
    button.addEventListener('click', () => {
      view.mode = button.dataset.mode;
      app
        .querySelectorAll('[data-mode]')
        .forEach((other) => other.classList.toggle('on', other === button));
      renderPanel(panel, trial, detail);
    }),
  );
  bindCompareBoxes();
}

async function renderCompare(token) {
  const selected = compareIds().map((id) =>
    trials.find((trial) => trial.id === id),
  );
  if (selected.length < 2) {
    app.innerHTML = `<h2>Сравнение</h2><div class="empty">Отметь 2–4 прогона одной задачи галочкой «сравнить» в списке повторов или на странице прогона. Сейчас отмечено: ${selected.length}.</div>`;
    return;
  }
  app.innerHTML = '<div class="empty">Загружаю прогоны…</div>';
  const details = await Promise.all(selected.map((trial) => loadTrial(trial)));
  if (token !== view.token) return;
  const paths = [
    ...new Set(
      details.flatMap((detail) => detail.diffs.base.map((file) => file.path)),
    ),
  ].sort();
  const columns = `grid-template-columns: repeat(${selected.length}, minmax(0, 1fr))`;
  const heads = selected
    .map((trial) => {
      const j5 = judgeAnswer(trial.result.judge, 'J5');
      return `<div class="col-head"><a href="${hashOf(trial)}"><b>${esc(trial.config)} · ${trial.repeat}</b></a> ${verdictBadge(trial.result)}
        <div class="small muted">J5 ${esc(j5 ?? '—')} · ${money(trial.result.cost_usd)} · ${minutes(trial.result.duration_s)}</div>
        <button class="link" data-uncompare="${esc(trial.id)}">убрать</button></div>`;
    })
    .join('');
  app.innerHTML = `<h2>Сравнение: ${esc(selected[0].task)} <span class="muted">${esc(taskInfo(selected[0].task))}</span></h2>
    <div class="small muted">Каждый вариант против base; файлы выровнены по пути.</div>
    <div class="columns" style="${columns}">${heads}</div><div id="rows"></div>`;
  const rows = document.getElementById('rows');
  for (const path of paths) {
    rows.insertAdjacentHTML(
      'beforeend',
      `<div class="path-row">${esc(path)}</div>`,
    );
    const row = document.createElement('div');
    row.className = 'columns';
    row.setAttribute('style', columns);
    details.forEach((detail, index) => {
      const file = detail.diffs.base.find(
        (candidate) => candidate.path === path,
      );
      if (!file) {
        row.insertAdjacentHTML(
          'beforeend',
          '<div class="untouched">не менял</div>',
        );
        return;
      }
      const cell = document.createElement('div');
      cell.style.minWidth = '0';
      drawDiff(cell, file.patch, 'line-by-line');
      cell.dataset.trial = selected[index].id;
      row.append(cell);
    });
    rows.append(row);
  }
  app.querySelectorAll('[data-uncompare]').forEach((button) =>
    button.addEventListener('click', () => {
      toggleCompare(
        trials.find((trial) => trial.id === button.dataset.uncompare),
        false,
      );
      route();
    }),
  );
}

function localLabels() {
  return readStorage(labelsKey, []);
}
function allLabels() {
  return latestLabels([...data.labels, ...localLabels()]);
}
function setLabel(trial, question, answer, comment) {
  const rest = localLabels().filter(
    (label) => !(label.trial === trial && label.question === question),
  );
  if (answer !== '') {
    const label = {
      trial,
      question,
      answer,
      labeled_at: new Date().toISOString(),
    };
    if (comment) label.comment = comment;
    rest.push(label);
  }
  writeStorage(labelsKey, rest);
}
function downloadLabels() {
  const labels = [...allLabels()].sort(
    (a, b) =>
      a.trial.localeCompare(b.trial, 'ru', { numeric: true }) ||
      a.question.localeCompare(b.question),
  );
  const blob = new Blob([`${JSON.stringify(labels, null, 2)}\n`], {
    type: 'application/json',
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = 'labels.json';
  link.click();
  URL.revokeObjectURL(link.href);
}

function agreementHtml() {
  const result = agreement(
    withResult.map((trial) => ({ id: trial.id, judge: trial.result.judge })),
    allLabels(),
  );
  if (result.trials === 0) {
    return '<div class="box">Совпадение с судьёй появится, когда будет оценён хотя бы один прогон этого запуска.</div>';
  }
  const stats = result.questions
    .filter((item) => item.total > 0)
    .map(
      (item) =>
        `<span><b>${item.question}</b>${item.question === 'J5' ? ' ±1' : ''} ${item.matched} из ${item.total}</span>`,
    )
    .join('');
  const mismatches = result.mismatches
    .map((item) => {
      const trial = trials.find((candidate) => candidate.id === item.trial);
      const link = trial
        ? `<a href="${hashOf(trial)}">${esc(item.trial)}</a>`
        : esc(item.trial);
      return `<li>${link} · ${item.question}: Ivan «${esc(item.human)}», судья «${esc(item.judge)}»</li>`;
    })
    .join('');
  return `<div class="box"><b>Совпадение с судьёй</b> <span class="muted small">(оценено прогонов: ${result.trials})</span>
    <div class="facts">${stats}</div>
    ${mismatches ? `<div class="small">Расхождения:</div><ul class="small">${mismatches}</ul>` : '<div class="small good">Расхождений нет.</div>'}</div>`;
}

function labelField(trial, question, labels) {
  const current = labels.find(
    (label) => label.trial === trial.id && label.question === question,
  );
  const choices = question === 'J5' ? ['1', '2', '3', '4', '5'] : answerChoices;
  const options = ['', ...choices]
    .map(
      (choice) =>
        `<option value="${choice}" ${current?.answer === choice ? 'selected' : ''}>${choice || '—'}</option>`,
    )
    .join('');
  return `<label title="${esc(questionNames[question])}">${question} · ${esc(questionNames[question])}
    <select data-trial="${esc(trial.id)}" data-question="${question}">${options}</select>
    <input placeholder="почему (необязательно)" data-comment="${esc(trial.id)}|${question}" value="${esc(current?.comment ?? '')}"></label>`;
}

function renderLabels() {
  const labels = allLabels();
  const cards = withResult
    .map((trial) => {
      const done = labels.filter((label) => label.trial === trial.id).length;
      return `<div class="label-card"><a href="${hashOf(trial)}"><b>${esc(trial.task)} · ${esc(trial.config)} · ${trial.repeat}</b></a>
        <span class="small muted">${esc(taskInfo(trial.task))} · оценено ${done} из ${questions.length}</span>
        <div class="label-grid">${questions.map((question) => labelField(trial, question, labels)).join('')}</div></div>`;
    })
    .join('');
  app.innerHTML = `<h2>Оценки Ivan</h2>${agreementHtml()}
    <div class="box"><button class="primary" id="download">Скачать оценки</button>
    <span class="small muted">labels.json со всеми оценками (из evals/human/labels.json и этого браузера) — положи его в evals/human/labels.json и закоммить. Оценки хранятся в браузере, пока их не скачаешь. Ответы судьи здесь скрыты, чтобы не подсказывать.</span></div>
    ${cards || '<div class="empty">Нет прогонов для оценки.</div>'}`;
  document.getElementById('download').addEventListener('click', downloadLabels);
  const save = (trialId, question) => {
    const select = app.querySelector(
      `select[data-trial="${CSS.escape(trialId)}"][data-question="${question}"]`,
    );
    const comment = app.querySelector(
      `input[data-comment="${CSS.escape(`${trialId}|${question}`)}"]`,
    );
    setLabel(trialId, question, select.value, comment.value.trim());
    const scroll = window.scrollY;
    renderLabels();
    window.scrollTo(0, scroll);
  };
  app
    .querySelectorAll('select[data-trial]')
    .forEach((select) =>
      select.addEventListener('change', () =>
        save(select.dataset.trial, select.dataset.question),
      ),
    );
  app.querySelectorAll('input[data-comment]').forEach((input) =>
    input.addEventListener('change', () => {
      const [trialId, question] = input.dataset.comment.split('|');
      save(trialId, question);
    }),
  );
}

function route() {
  view.token += 1;
  const token = view.token;
  updateNav();
  const parts = location.hash
    .slice(1)
    .split('/')
    .filter(Boolean)
    .map(decodeURIComponent);
  const done = (promise) =>
    promise?.catch((error) => {
      app.innerHTML = `<div class="empty bad">${esc(error.message)}</div>`;
    });
  if (parts[0] === 'compare') return done(renderCompare(token));
  if (parts[0] === 'labels') return renderLabels();
  if (parts.length === 2) return renderRepeats(parts[0], parts[1]);
  if (parts.length === 3)
    return done(renderTrial(parts[0], parts[1], parts[2], token));
  return renderTable();
}

window.addEventListener('hashchange', () => {
  route();
  window.scrollTo(0, 0);
});
route();
