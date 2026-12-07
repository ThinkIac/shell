import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { compile } from 'svelte/compiler'

const component = new URL('../components/ProgressMessage.svelte', import.meta.url)

test('resumo legado compila com título padrão e conteúdo escapado', async () => {
  const { js } = compile(readFileSync(component, 'utf8'), { generate: 'ssr' })
  const code = js.code.replaceAll('svelte/internal', import.meta.resolve('svelte/internal'))
  const rendered = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'))
  const { html } = rendered.default.render({ text: 'Verifiquei os dados. <script>inseguro</script>\nVou aplicar o ajuste.' })
  assert.match(html, /<details[^>]*class="progress-message/)
  assert.doesNotMatch(html, /<details[^>]*\sopen(?:\s|>|=)/)
  assert.match(html, /<summary/)
  assert.match(html, /Progresso/)
  assert.match(html, /&lt;script(?:>|&gt;)/)
  assert.doesNotMatch(html, /<script>inseguro/)
  assert.match(html, /Vou aplicar o ajuste/)
})

test('MessageList compila com o componente de progresso', () => {
  for (const generate of ['dom', 'ssr']) {
    assert.doesNotThrow(() => compile(readFileSync(new URL('../MessageList.svelte', import.meta.url), 'utf8'), { generate }))
  }
})


test('o último abre, o anterior fecha e o usuário pode reabrir pelo título', async () => {
  const { chromium } = await import('playwright')
  const { build } = await import('esbuild')
  const { js } = compile(readFileSync(component, 'utf8'), { generate: 'dom' })
  const bundle = await build({ stdin: { contents: js.code.replace('export default', 'window.ProgressMessage ='), resolveDir: process.cwd() }, bundle: true, write: false, format: 'iife' })
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
  try {
    const page = await browser.newPage()
    await page.setContent('<main style="width:240px"></main>')
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    await page.evaluate(() => {
      window.first = new window.ProgressMessage({ target: document.querySelector('main'), props: { title: 'Dados conferidos', text: 'Texto completo anterior', latest: true } })
    })
    assert.equal(await page.locator('details').evaluate(el => el.open), true)
    await page.evaluate(() => {
      window.first.$set({ latest: false })
      new window.ProgressMessage({ target: document.querySelector('main'), props: { title: 'Aplicando ajuste', text: 'Texto completo atual', latest: true } })
    })
    assert.deepEqual(await page.locator('details').evaluateAll(els => els.map(el => el.open)), [false, true])
    assert.deepEqual((await page.locator('summary').allTextContents()).map(text => text.trim()), ['Dados conferidos', 'Aplicando ajuste'])
    await page.locator('summary').first().click()
    assert.equal(await page.locator('details').first().evaluate(el => el.open), true)
    assert.equal(await page.locator('.content').first().textContent(), 'Texto completo anterior')
  } finally { await browser.close() }
})
