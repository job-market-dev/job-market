// Собирает страницы из исходников docs/architecture в docs/architecture/.build.
// Исходники: README.md в корне и в каждой папке темы, диаграммы — .mmd рядом.
// Строка `@diagram файл.mmd` заменяется диаграммой Mermaid. Markdown и Mermaid
// рисует браузер (marked и mermaid с CDN), поэтому сборка без зависимостей.
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'architecture');
const out = join(root, '.build');

async function expand(dir) {
  const text = await readFile(join(dir, 'README.md'), 'utf8');
  const lines = await Promise.all(
    text.split('\n').map(async (line) => {
      const match = /^@diagram\s+(\S+\.mmd)\s*$/.exec(line);
      if (!match) return line;
      const diagram = await readFile(join(dir, match[1]), 'utf8');
      return '```mermaid\n' + diagram.trimEnd() + '\n```';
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
.mermaid svg{max-width:100%;height:auto;cursor:zoom-in}.mermaid.full svg{max-width:none;cursor:zoom-out}.hint{color:var(--muted);font-size:13px;margin:-8px 0 16px}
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
</style>
</head>
<body>
${back}
<main id="doc"></main>
<script type="module">
import { marked } from 'https://cdn.jsdelivr.net/npm/marked@15/lib/marked.esm.js';
import mermaid from 'https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs';
const doc = document.getElementById('doc');
doc.innerHTML = marked.parse(${source});
for (const code of doc.querySelectorAll('code.language-mermaid')) {
  const div = document.createElement('div');
  div.className = 'mermaid';
  div.textContent = code.textContent;
  div.addEventListener('click', () => div.classList.toggle('full'));
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = 'Клик по диаграмме — в полный размер и обратно.';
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
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
mermaid.initialize({ startOnLoad: false, theme: dark ? 'dark' : 'default', er: { useMaxWidth: false }, sequence: { useMaxWidth: false }, flowchart: { useMaxWidth: false }, c4: { useMaxWidth: false } });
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
