import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { load } from 'cheerio'

import { context } from '#/config/nunjucks/context/context.js'
import { nunjucksConfig } from '#/config/nunjucks/nunjucks.js'
import { initCattleSelection } from './select-cattle.js'

const view = readFileSync(
  new URL(
    '../../server/routes/report-vaccination/select-cattle.njk',
    import.meta.url
  ),
  'utf8'
)
const env = nunjucksConfig.options.compileOptions.environment
const sheets = Array.from({ length: 6 }, (_, index) => ({
  range: '0029–0029',
  rows: [
    {
      number: index + 1,
      selectionKey: String(index + 1),
      earTag: `UK ${index}0029`,
      earTagParts: { prefix: `UK ${index}`, lastFour: '0029' },
      hasDuplicateLastFour: true,
      isIneligible: index === 5
    }
  ]
}))
const html = env.renderString(view, {
  ...context(),
  sheets,
  farmName: 'Tarbh Farm',
  crumb: 'token',
  firstPage: 1,
  pageNumber: 1,
  totalPages: sheets.length,
  selectableCount: 5,
  formUrl: '/select?view=all'
})
const formHtml = load(html)('[data-select-cattle]').toString()

describe('enhanced cattle selection', () => {
  let browser
  let document
  let form
  let search
  let fetch

  function mount(hash = '') {
    browser = new Window({ url: 'http://localhost/select' + hash })
    document = browser.document
    document.body.innerHTML = formHtml
    form = document.querySelector('form')
    search = document.querySelector('#ear-tag-search')
    fetch = browser.fetch = vi.fn().mockResolvedValue({ status: 204 })
  }

  function start(hash = '') {
    mount(hash)
    initCattleSelection(document, browser)
  }

  afterEach(async () => {
    await browser.happyDOM.close()
  })

  function press(key) {
    search.dispatchEvent(
      new browser.KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true
      })
    )
  }

  function type(query) {
    search.value = query
    search.dispatchEvent(new browser.Event('input'))
  }

  function mountNativeSheet() {
    mount()
    form.dataset.allSheetsUrl = '/select/page-2?view=all'
    form.setAttribute('action', '/select/page-2')
    for (const section of form.querySelectorAll('section')) {
      if (!section.querySelector('#animal-2')) section.remove()
    }
  }

  test('upgrades a native sheet and searches cattle on a different sheet', async () => {
    mountNativeSheet()
    fetch.mockResolvedValueOnce({
      ok: true,
      text: async () =>
        formHtml.replace('data-initial-page="1"', 'data-initial-page="2"')
    })
    await initCattleSelection(document, browser)
    expect(fetch).toHaveBeenCalledWith('/select/page-2?view=all')
    expect(document.querySelector('section:not([hidden]) h2').id).toBe('page-2')
    search = document.querySelector('#ear-tag-search')
    type('0029')
    document.querySelector('[role="option"]').click()
    expect(document.querySelector('#animal-1').checked).toBe(true)
    expect(fetch.mock.lastCall[0]).toBe('/select?view=all')
  })

  test('keeps the native form usable when the enhanced checklist cannot load', async () => {
    mountNativeSheet()
    fetch.mockRejectedValueOnce(new Error('Offline'))
    await initCattleSelection(document, browser)
    expect(document.querySelector('form')).toBe(form)
    expect(form.querySelector('[name="cattle"]').disabled).toBe(false)
    expect(form.getAttribute('action')).toBe('/select/page-2')
  })

  test('preserves ticks made while the enhanced checklist is loading', async () => {
    mountNativeSheet()
    const loading = Promise.withResolvers()
    fetch.mockReturnValueOnce(loading.promise)
    const ready = initCattleSelection(document, browser)
    form.querySelector('#animal-2').click()
    loading.resolve({ ok: true, text: async () => formHtml })
    await ready
    expect(document.querySelector('form')).toBe(form)
    expect(form.querySelector('#animal-2').checked).toBe(true)
  })

  test('opens the sheet from the URL, shows neighbouring links and supports browser history', () => {
    start('#page-4')
    expect(document.querySelector('section:not([hidden]) h2').id).toBe('page-4')
    expect(document.querySelectorAll('[data-enhanced][hidden]')).toHaveLength(0)
    expect(document.querySelector('[aria-current="page"]').hash).toBe('#page-4')
    expect(
      document.querySelector('li a[href="#page-2"]').parentElement.hidden
    ).toBe(true)
    document.querySelector('a[rel="next"]').click()
    expect(browser.location.hash).toBe('#page-5')
    expect(document.activeElement.id).toBe('page-5')
    browser.history.replaceState(null, '', '#page-1')
    browser.dispatchEvent(new browser.Event('hashchange'))
    expect(document.activeElement.id).toBe('page-1')
    expect(document.querySelector('a[rel="prev"]').parentElement.hidden).toBe(
      true
    )
  })

  test('keeps the pagination above the checklist and above the action buttons in sync', () => {
    start()
    const navs = [...form.querySelectorAll('nav.govuk-pagination')]
    expect(navs).toHaveLength(2)
    const [top, bottom] = navs
    expect(
      bottom.nextElementSibling.classList.contains('govuk-button-group')
    ).toBe(true)
    expect(top.nextElementSibling.hasAttribute('data-cattle-page')).toBe(true)

    bottom.querySelector('[rel="next"]').click()
    expect(document.activeElement.id).toBe('page-2')
    for (const nav of navs) {
      expect(nav.hidden).toBe(false)
      expect(nav.querySelector('[aria-current="page"]').hash).toBe('#page-2')
      expect(nav.querySelector('[rel="prev"]').hash).toBe('#page-1')
    }

    top.querySelector('a[href="#page-6"]').click()
    for (const nav of navs) {
      expect(nav.querySelector('[aria-current="page"]').hash).toBe('#page-6')
      expect(nav.querySelector('[rel="next"]').parentElement.hidden).toBe(true)
    }
    bottom.querySelector('[rel="prev"]').click()
    expect(document.activeElement.id).toBe('page-5')
  })

  test('finds duplicate endings, chooses the exact animal by keyboard and saves immediately', () => {
    start()
    type('0020')
    expect(document.querySelector('[data-search-status]').textContent).toBe(
      'No matching ear tags'
    )
    type('0029')
    expect(document.querySelectorAll('[role="option"]')).toHaveLength(6)
    press('ArrowDown')
    press('ArrowDown')
    expect(search.getAttribute('aria-activedescendant')).toBe('match-animal-2')
    press('Enter')
    expect(browser.location.hash).toBe('#page-2')
    expect(document.activeElement.id).toBe('animal-2')
    expect(document.activeElement.checked).toBe(true)
    expect(document.querySelector('.app-cattle-row--found')).toBeTruthy()
    expect(document.querySelector('[role="status"] dd').textContent).toBe(
      '1 of 5'
    )
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toEqual({
      action: 'autosave',
      cattle: ['2'],
      deselected: [],
      crumb: 'token'
    })

    type('00')
    press('Escape')
    expect(search.getAttribute('aria-expanded')).toBe('false')
    press('ArrowUp')
    press('Enter')
    expect(browser.location.hash).toBe('#page-6')
    expect(document.activeElement.tagName).toBe('TR')
    expect(document.querySelector('#animal-6').checked).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  test('chooses a suggestion by pointer and keeps already selected animals checked', async () => {
    start()
    document.querySelector('#animal-1').click()
    await Promise.resolve()
    type('0029')
    document.querySelector('[role="option"]').click()
    expect(document.querySelector('#animal-1').checked).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  test('saves rapid changes in order, finishes autosaving before continuing and reports failures', async () => {
    start()
    const firstSave = Promise.withResolvers()
    const lastSave = Promise.withResolvers()
    fetch
      .mockReturnValueOnce(firstSave.promise)
      .mockReturnValueOnce(lastSave.promise)
    const selectPage = document.querySelector('#select-page-1')
    selectPage.click()
    selectPage.click()
    document.querySelector('#animal-2').click()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(document.querySelector('#animal-1').checked).toBe(false)
    expect(document.querySelector('#select-page-6').disabled).toBe(true)
    const button = form.querySelector('[data-continue]')
    expect(button.value).toBe('continue')
    const submit = new browser.SubmitEvent('submit', {
      cancelable: true,
      submitter: button
    })
    form.requestSubmit = vi.fn()
    form.dispatchEvent(submit)
    expect(submit.defaultPrevented).toBe(true)

    firstSave.resolve({ status: 204 })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toMatchObject({
      cattle: ['2'],
      deselected: ['1']
    })
    lastSave.reject(new Error('Offline'))
    await vi.waitFor(() =>
      expect(form.requestSubmit).toHaveBeenCalledWith(button)
    )
    expect(document.querySelector('[data-save-error]').hidden).toBe(false)

    document.querySelector('#animal-2').click()
    await vi.waitFor(() =>
      expect(document.querySelector('[data-save-error]').hidden).toBe(true)
    )
  })
})
