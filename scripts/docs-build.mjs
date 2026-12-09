// Собирает страницы из исходников docs/architecture в docs/architecture/.build.
// Исходники: README.md в корне и в каждой папке темы, диаграммы — .mmd рядом.
// Строка `@diagram файл.mmd` заменяется диаграммой Mermaid. Markdown и Mermaid
// рисует браузер (marked и mermaid с CDN), поэтому сборка без зависимостей.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'architecture');
const out = join(root, '.build');

// ER-диаграмма для чтения: столбец пишется «имя тип», а не «тип имя» как в исходнике,
// раскладка — ELK, чтобы связи и подписи не накладывались.
function forReading(diagram) {
  if (!diagram.startsWith('erDiagram')) return diagram;
  let inEntity = false;
  const lines = diagram.split('\n').map((line) => {
    if (/\{\s*$/.test(line)) inEntity = true;
    else if (/^\s*\}\s*$/.test(line)) inEntity = false;
    else if (inEntity) return line.replace(/^(\s*)(\S+)\s+(\S+)/, '$1$3 $2');
    return line;
  });
  return '---\nconfig:\n  layout: elk\n---\n' + lines.join('\n');
}

async function expand(dir) {
  const text = await readFile(join(dir, 'README.md'), 'utf8');
  const lines = await Promise.all(
    text.split('\n').map(async (line) => {
      const match = /^@diagram\s+(\S+\.mmd)\s*$/.exec(line);
      if (!match) return line;
      const diagram = await readFile(join(dir, match[1]), 'utf8');
      return '```mermaid\n' + forReading(diagram.trimEnd()) + '\n```';
    }),
  );
  // Ссылки между исходниками ведут на собранные страницы.
  return lines.join('\n').replaceAll(/\]\(([\w-]+)\/README\.md\)/g, ']($1.html)').replaceAll(/\]\(\.\.\/([\w-]+)\/README\.md\)/g, ']($1.html)').replaceAll(/\]\(\.\.\/README\.md\)/g, '](index.html)');
}

function page(title, markdown, isIndex) {
  const back = isIndex ? '' : '<nav><a href="index.html">← Архитектура</a></nav>';
  const source = JSON.stringify(markdown).replaceAll('<', '\\u003c');
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<style>
:root{--bg:#f6f7f9;--card:#fff;--fg:#1f2328;--muted:#59636e;--line:#d0d7de;--soft:#eef1f4;--accent:#0969da;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--card:#151b23;--fg:#e6edf3;--muted:#9198a1;--line:#3d444d;--soft:#212830;--accent:#4493f8}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif}
main{max-width:1100px;margin:32px auto;padding:32px 40px;background:var(--card);border:1px solid var(--line);border-radius:12px}
nav{max-width:1100px;margin:24px auto 0;padding:0 8px}
a{color:var(--accent)}
code{font-family:var(--mono);font-size:.88em;background:var(--soft);padding:.1em .35em;border-radius:4px}
h1{margin-top:0}h3{margin-top:2em}h4{margin:2em 0 .6em;font-size:17px;padding:6px 12px;border-left:4px solid var(--accent);background:var(--soft);border-radius:4px}h5{margin:1.6em 0 .3em;font-size:16px}h5+p{margin-top:0;color:var(--muted);font-size:14px}h2{margin-top:2em;padding-bottom:.3em;border-bottom:1px solid var(--line)}
table{border-collapse:collapse;width:100%;margin:12px 0;font-size:14px}
th,td{border:1px solid var(--line);padding:6px 10px;text-align:left;vertical-align:top}
th{background:var(--soft)}
.mermaid svg{max-width:100%;height:auto;cursor:zoom-in}.hint{color:var(--muted);font-size:13px;margin:-8px 0 16px}
pre{background:var(--soft);border:1px solid var(--line);border-radius:8px;padding:12px 14px;overflow-x:auto;font-size:13px;line-height:1.45}pre code{background:none;padding:0;overflow-wrap:normal;font-size:inherit}
@media (max-width:700px){
code{overflow-wrap:anywhere}pre code{overflow-wrap:normal}
main{margin:0;padding:20px 16px;border:0;border-radius:0}nav{margin:16px 0 0;padding:0 16px}
table,thead,tbody,tr,th,td{display:block;width:100%}thead{display:none}
tr{border:1px solid var(--line);border-radius:8px;margin:12px 0;padding:6px 12px}
td{border:0;padding:4px 0}td::before{content:attr(data-label);display:block;color:var(--muted);font-size:12px}
.cols td::before{content:none}.cols td:first-child{font-weight:600}
.cols td:nth-child(2),.cols td:nth-child(3),.cols td:nth-child(4){display:inline;width:auto;color:var(--muted);font-size:14px}
.cols td:nth-child(3)::before,.cols td:nth-child(4):not(:empty)::before{content:' · ';display:inline;color:var(--muted);font-size:inherit}
.cols td:nth-child(4):empty{display:none}
.cols td:last-child{padding-top:6px}
}
.mermaid{margin:16px 0;padding:16px;border:1px solid var(--line);border-radius:8px;overflow-x:auto;background:var(--card)}
.attribute-type{font-weight:600}
#viewer{position:fixed;inset:0;z-index:10;background:var(--bg);overflow:hidden;touch-action:none}
#viewer[hidden]{display:none}
#stage{position:absolute;left:0;top:0;transform-origin:0 0}
#stage svg{display:block;max-width:none}
#tools{position:fixed;top:12px;right:12px;z-index:11;display:flex;gap:8px}
#tools button{width:44px;height:44px;border-radius:22px;border:1px solid var(--line);background:var(--card);color:inherit;font-size:20px}
</style>
</head>
<body>
${back}
<main id="doc"></main>
<div id="viewer" hidden><div id="stage"></div><div id="tools"><button id="zoom-in" aria-label="Увеличить">+</button><button id="zoom-out" aria-label="Уменьшить">−</button><button id="zoom-fit" aria-label="Целиком">⤢</button><button id="close" aria-label="Закрыть">✕</button></div></div>
<script type="module">
import { marked } from 'https://cdn.jsdelivr.net/npm/marked@15/lib/marked.esm.js';
import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
import elkLayouts from 'https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@1/dist/mermaid-layout-elk.esm.min.mjs';
const doc = document.getElementById('doc');
doc.innerHTML = marked.parse(${source});
for (const code of doc.querySelectorAll('code.language-mermaid')) {
  const div = document.createElement('div');
  div.className = 'mermaid';
  div.textContent = code.textContent;
  div.addEventListener('click', () => openViewer(div.querySelector('svg')));
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = 'Нажмите на диаграмму — она откроется на весь экран: щипок на экране или тачпаде, кнопки +/− или двойной тап — масштаб; перетаскивание или прокрутка — сдвиг.';
  code.parentElement.replaceWith(div, hint);
}
// На узком экране строка таблицы — карточка: подпись столбца берётся из шапки.
for (const table of doc.querySelectorAll('table')) {
  const labels = [...table.querySelectorAll('thead th')].map((th) => th.textContent);
  // Таблица столбцов на узком экране: имя, строка «тип · NULL · по умолчанию», описание.
  if (labels[0] === 'Столбец') table.classList.add('cols');
  for (const row of table.querySelectorAll('tbody tr')) {
    [...row.children].forEach((td, i) => td.setAttribute('data-label', labels[i] ?? ''));
  }
}
const viewer = document.getElementById('viewer');
const stage = document.getElementById('stage');
const view = { x: 0, y: 0, scale: 1, min: 0.1, max: 8 };
const pointers = new Map();
let gesture;
let fitView;
function render() {
  stage.style.transform = 'translate(' + view.x + 'px, ' + view.y + 'px) scale(' + view.scale + ')';
}
function zoomAt(px, py, factor) {
  const scale = Math.min(view.max, Math.max(view.min, view.scale * factor));
  const k = scale / view.scale;
  view.x = px - (px - view.x) * k;
  view.y = py - (py - view.y) * k;
  view.scale = scale;
}
function openViewer(svg) {
  if (!svg) return;
  const copy = svg.cloneNode(true);
  copy.removeAttribute('style');
  stage.replaceChildren(copy);
  viewer.hidden = false;
  document.body.style.overflow = 'hidden';
  const box = copy.viewBox.baseVal;
  const width = parseFloat(copy.getAttribute('width')) || box.width;
  const height = parseFloat(copy.getAttribute('height')) || box.height;
  copy.setAttribute('width', width);
  copy.setAttribute('height', height);
  const fit = Math.min(innerWidth / width, innerHeight / height) * 0.95;
  fitView = {
    scale: fit,
    min: fit / 2,
    max: Math.max(8, fit * 8),
    x: (innerWidth - width * fit) / 2,
    y: (innerHeight - height * fit) / 2,
  };
  Object.assign(view, fitView);
  render();
}
function closeViewer() {
  pointers.clear();
  gesture = undefined;
  stage.replaceChildren();
  viewer.hidden = true;
  document.body.style.overflow = '';
}
function readGesture() {
  const [a, b] = [...pointers.values()];
  if (!b) return { x: a.x, y: a.y, distance: 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
}
viewer.addEventListener('pointerdown', (event) => {
  if (event.target.closest('button')) return;
  viewer.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  gesture = readGesture();
});
viewer.addEventListener('pointermove', (event) => {
  if (!pointers.has(event.pointerId)) return;
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const next = readGesture();
  if (gesture.distance && next.distance) zoomAt(next.x, next.y, next.distance / gesture.distance);
  view.x += next.x - gesture.x;
  view.y += next.y - gesture.y;
  gesture = next;
  render();
});
for (const type of ['pointerup', 'pointercancel']) {
  viewer.addEventListener(type, (event) => {
    pointers.delete(event.pointerId);
    gesture = pointers.size ? readGesture() : undefined;
  });
}
viewer.addEventListener('wheel', (event) => {
  event.preventDefault();
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1;
  if (event.ctrlKey || event.metaKey) {
    zoomAt(event.clientX, event.clientY, Math.exp(-event.deltaY * unit * 0.01));
  } else {
    view.x -= event.deltaX * unit;
    view.y -= event.deltaY * unit;
  }
  render();
}, { passive: false });
let gestureScale = 1;
viewer.addEventListener('gesturestart', (event) => {
  event.preventDefault();
  gestureScale = 1;
});
viewer.addEventListener('gesturechange', (event) => {
  event.preventDefault();
  zoomAt(event.clientX, event.clientY, event.scale / gestureScale);
  gestureScale = event.scale;
  render();
});
function zoomCenter(factor) {
  zoomAt(innerWidth / 2, innerHeight / 2, factor);
  render();
}
document.getElementById('zoom-in').addEventListener('click', () => zoomCenter(1.5));
document.getElementById('zoom-out').addEventListener('click', () => zoomCenter(1 / 1.5));
document.getElementById('zoom-fit').addEventListener('click', () => {
  Object.assign(view, fitView);
  render();
});
viewer.addEventListener('dblclick', (event) => {
  zoomAt(event.clientX, event.clientY, 2);
  render();
});
document.getElementById('close').addEventListener('click', closeViewer);
addEventListener('keydown', (event) => event.key === 'Escape' && closeViewer());
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
mermaid.registerLayoutLoaders(elkLayouts);
const erColors = dark
  ? { rowOdd: '#1c2230', rowEven: '#262d3d', primaryTextColor: '#eef1f6', textColor: '#eef1f6', lineColor: '#9aa4b5' }
  : { rowOdd: '#ffffff', rowEven: '#f1f4f9', primaryTextColor: '#1a1d24', textColor: '#1a1d24' };
mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default', themeVariables: erColors, er: { useMaxWidth: false }, sequence: { useMaxWidth: false }, flowchart: { useMaxWidth: false }, c4: { useMaxWidth: false } });
await mermaid.run();
</script>
</body>
</html>
`;
}

const title = (markdown) => /^#\s+(.+)$/m.exec(markdown)?.[1] ?? 'Архитектура';

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const index = await expand(root);
await writeFile(join(out, 'index.html'), page(title(index), index, true));

const entries = await readdir(root, { withFileTypes: true });
for (const entry of entries) {
  if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
  const markdown = await expand(join(root, entry.name));
  await writeFile(join(out, `${entry.name}.html`), page(title(markdown), markdown, false));
}
console.log(`docs: ${out}`);
