import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const bundle = await build({
  entryPoints: ['src/main.tsx'],
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  jsx: 'automatic',
  
  loader: { '.md': 'text' },
  define: { 'process.env.NODE_ENV': '"production"' },
});
const script = bundle.outputFiles[0].text.replaceAll('</script', '<\\/script');
const styles = readFileSync('node_modules/@mantine/core/styles.css', 'utf8');
writeFileSync(
  process.argv[2] ?? 'evals-ui.html',
  `<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Эвалы агента: макет</title><meta name="claude:search" content="Кликабельный макет веб-интерфейса для эвалов кодингового агента. Можно посмотреть прогоны, сравнить конфиги агента по зачтённым попыткам, тестам, оценкам судьи и цене, открыть отдельную попытку с диффом и запустить новый прогон. Похоже на панели сравнения экспериментов в инструментах оценки LLM."><style>${styles}</style></head><body><div id="root"></div><script>${script}</script></body></html>`,
);
