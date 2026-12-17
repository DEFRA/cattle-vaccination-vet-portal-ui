import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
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
const rows = [1, 2, 3].map((number) => ({
  number,
  selectionKey: String(number),
  earTag: 'UK ' + number + '0029',
  earTagParts: { prefix: 'UK ' + number, lastFour: '0029' },
  checked: number === 1,
  isIneligible: number === 3
}))
const earTags = [
  ...rows.map((row) => ({ label: row.earTag, key: row.selectionKey })),
  { label: 'UK 40029', key: '4' }
]
const html = env.renderString(view, {
  ...context(),
  sheet: { rows, range: '0029–0029' },
  earTags,
  pageNumber: 1,
  totalPages: 2,
  selectableCount: 3,
  selectedCount: 2,
  crumb: 'token',
  formUrl: '/select',
  pagination: {
    items: [
      { number: 1, current: true, href: '/select' },
      { number: 2, href: '/select/page-2' }
    ],
    next: { href: '/select/page-2' }
  }
})
const formHtml = load(html)('[data-select-cattle]').toString()

describe('enhanced cattle selection', () => {
  let browser, document, form, search, fetch, location

  function start(hash = '') {
    browser = new Window({ url: 'http://localhost/select' + hash })
    document = browser.document
    document.body.innerHTML = formHtml
    form = document.querySelector('form')
    search = document.querySelector('#ear-tag-search')
    fetch = vi.fn().mockResolvedValue({ status: 204 })
    location = { hash, assign: vi.fn(), reload: vi.fn() }
    initCattleSelection(document, {
      fetch,
      location,
      addEventListener: browser.addEventListener.bind(browser)
    })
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

  test('counts other sheets and updates the count when selecting or clearing this sheet', async () => {
    start()
    const selectPage = form.querySelector('[data-select-page]')
    expect(selectPage.indeterminate).toBe(true)
    expect(form.querySelector('dd').textContent).toBe('2 of 3')
    selectPage.click()
    expect(form.querySelector('dd').textContent).toBe('3 of 3')
    expect(form.querySelector('#animal-3').checked).toBe(false)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1))
    selectPage.click()
    expect(form.querySelector('dd').textContent).toBe('1 of 3')
    expect(form.querySelector('[data-continue]').value).toBe('review')
  })

  test('finds matching suffixes across sheets and picks the exact result with the keyboard', () => {
    start()
    type('9999')
    expect(form.querySelector('[data-search-status]').textContent).toBe(
      'No matching ear tags'
    )
    type('0029')
    expect(form.querySelectorAll('[role="option"]')).toHaveLength(4)
    press('ArrowDown')
    press('ArrowDown')
    expect(search.getAttribute('aria-activedescendant')).toBe('match-animal-2')
    press('Enter')
    expect(document.activeElement.id).toBe('animal-2')
    expect(form.querySelector('dd').textContent).toBe('3 of 3')
    expect(fetch.mock.lastCall[0]).toBe('/select')
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toEqual({
      action: 'autosave',
      crumb: 'token',
      cattle: ['2'],
      deselected: []
    })
  })

  test('submits the current sheet and off-page pick, including after Escape', () => {
    start()
    form.requestSubmit = vi.fn()
    type('00')
    press('Escape')
    expect(search.getAttribute('aria-expanded')).toBe('false')
    press('ArrowUp')
    press('Enter')
    expect(form.requestSubmit).toHaveBeenCalledWith(form.elements.pick)
    expect(form.elements.pick.value).toBe('4')
    expect(form.elements.pickKey.value).toBe('4')
  })

  test('focuses a cross-page result without changing it on reload and keeps disabled rows unticked', () => {
    start('#row-3')
    expect(document.activeElement.tagName).toBe('TR')
    type('0029')
    document.querySelector('#match-animal-1').click()
    expect(document.activeElement.id).toBe('animal-1')
    expect(fetch).not.toHaveBeenCalled()
  })

  test('waits for all queued ticks before following either pagination bar', async () => {
    start()
    const first = Promise.withResolvers()
    const last = Promise.withResolvers()
    fetch.mockReturnValueOnce(first.promise).mockReturnValueOnce(last.promise)
    form.querySelector('#animal-1').click()
    form.querySelector('#animal-2').click()
    const click = new browser.MouseEvent('click', {
      bubbles: true,
      cancelable: true
    })
    form.querySelectorAll('nav a[rel="next"]')[1].dispatchEvent(click)
    expect(click.defaultPrevented).toBe(true)
    expect(location.assign).not.toHaveBeenCalled()
    first.resolve({ status: 204 })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toMatchObject({
      cattle: ['2'],
      deselected: []
    })
    last.resolve({ status: 204 })
    await vi.waitFor(() =>
      expect(location.assign).toHaveBeenCalledWith(
        'http://localhost/select/page-2'
      )
    )
  })

  test('saves a checkbox again if it was cleared during an outstanding save', async () => {
    start()
    const firstSave = Promise.withResolvers()
    fetch.mockReturnValueOnce(firstSave.promise)
    const checkbox = form.querySelector('#animal-2')
    checkbox.click()
    checkbox.click()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetch.mock.lastCall[1].body).cattle).toEqual(['2'])

    firstSave.resolve({ status: 204 })
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2))
    expect(JSON.parse(fetch.mock.lastCall[1].body)).toMatchObject({
      cattle: [],
      deselected: ['2']
    })
  })

  test('keeps unsaved ticks on failure and retries before navigating', async () => {
    start()
    fetch
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce({ status: 500 })
    form.querySelector('#animal-2').click()
    const error = form.querySelector('[data-save-error]')
    await vi.waitFor(() => expect(error.hidden).toBe(false))
    form.querySelector('nav a[rel="next"]').click()
    await setImmediate()
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(location.assign).not.toHaveBeenCalled()
    expect(form.querySelector('#animal-2').checked).toBe(true)
    form.querySelector('nav a[rel="next"]').click()
    await vi.waitFor(() => expect(location.assign).toHaveBeenCalledOnce())
    expect(error.hidden).toBe(true)
  })

  test('submits the current values after an outstanding autosave fails', async () => {
    start()
    const saving = Promise.withResolvers()
    fetch.mockReturnValueOnce(saving.promise)
    form.querySelector('#animal-2').click()
    const button = form.querySelector('[data-continue]')
    const submit = new browser.SubmitEvent('submit', {
      cancelable: true,
      submitter: button
    })
    form.requestSubmit = vi.fn()
    form.dispatchEvent(submit)
    expect(submit.defaultPrevented).toBe(true)
    saving.reject(new Error('Offline'))
    await vi.waitFor(() =>
      expect(form.requestSubmit).toHaveBeenCalledWith(button)
    )
  })
})
