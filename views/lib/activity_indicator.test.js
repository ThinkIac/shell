import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from 'svelte/compiler';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { insertAssistantUpdate } from './turn_update.js';

const packages = fileURLToPath(new URL('../../..', import.meta.url));

test('indicador fica abaixo da mensagem secundária, sem duplicação ou sobreposição', async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  try {
    for (const surface of ['agent', 'shell']) {
      const entry = path.join(packages, surface, 'views/MessageList.svelte');
      // Keep the actual list, loader and progress component. Unrelated artifact
      // renderers and network services are isolated from this layout regression.
      const bundle = await build({
        stdin: { contents: `import List from ${JSON.stringify(entry)}; window.List = List;`, resolveDir: packages },
        bundle: true, write: false, format: 'iife',
        plugins: [{ name: 'message-list-fixture', setup(builder) {
          builder.onLoad({ filter: /\.svelte$/ }, ({ path: component }) => {
            const real = component === entry || /\/(SigmaLoader|ProgressMessage)\.svelte$/.test(component);
            const source = real ? readFileSync(component, 'utf8') : '<span></span>';
            const { js } = compile(source, { generate: 'dom', filename: component });
            return { contents: js.code, resolveDir: path.dirname(component) };
          });
          builder.onLoad({ filter: /\/lib\/markdown\.js$/ }, () => ({ contents:
            'export const renderMarkdown = text => String(text).replaceAll("<", "&lt;");' }));
          builder.onLoad({ filter: /\/views\/api\.js$/ }, () => ({ contents: 'export async function api() {}' }));
        } }],
      });
      for (const width of [360, 1280]) {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        await page.setContent('<main style="height:760px;--txt:gray"></main>');
        await page.addScriptTag({ content: bundle.outputFiles[0].text });
        const base = [{ role: 'user', content: 'Pedido original' },
          { role: 'assistant', streaming: true, content: '', steps: [] },
          { role: 'user', content: 'Mensagem secundária', queued: true }];
        const update = { role: 'assistant', content: 'Resposta do supervisor', turnUpdateId: 'reply-1' };
        const histories = [base, [...base.slice(0, -1), update],
          insertAssistantUpdate(base, update, () => ({ role: 'assistant', streaming: true, content: '', steps: [] }))];
        for (const history of histories) {
          await page.evaluate(history => {
            window.list?.$destroy();
            window.list = new window.List({ target: document.querySelector('main'), props: { history, loading: true } });
          }, history);
          const loader = page.locator('.sigma-wave');
          assert.equal(await loader.count(), 1, `${surface}/${width}: apenas um indicador`);
          const latestText = history.at(-1).content || 'Mensagem secundária';
          const message = page.getByText(latestText, { exact: true });
          const box = await message.boundingBox();
          const indicator = await loader.boundingBox();
          assert.ok(indicator.y >= box.y + box.height, `${surface}/${width}: indicador abaixo da mensagem`);
          assert.ok(indicator.x >= 0 && indicator.x + indicator.width <= width, 'indicador dentro da janela');
        }
        await page.close();
      }
    }
  } finally { await browser.close(); }
});
