import { load } from 'cheerio'

import { statusCodes } from '#/server/common/constants/status-codes.js'
import { backendRequest } from '#/server/common/helpers/backend-client.js'
import { createServer } from '#/server/server.js'

vi.mock('#/server/common/helpers/backend-client.js', () => ({
  backendRequest: vi.fn()
}))

const taskListUrl = '/work-orders/BTBWOV-00002'
const reportUrl = `${taskListUrl}/work-lists/list-1/report-vaccination`
const dateUrl = `${reportUrl}/date`
const batchDetailsUrl = `${reportUrl}/vaccine-batch-details`
const pageUrl = `${reportUrl}/all-cattle-vaccinated`
const selectCattleUrl = `${reportUrl}/select-vaccinated-cattle`
const checkAnswersUrl = `${reportUrl}/check-answers`
const dateValues = {
  'vaccination-date-day': '12',
  'vaccination-date-month': '10',
  'vaccination-date-year': '2020'
}
const batchValues = {
  'vaccine-batch-number': '125007G',
  'vaccine-expiry-month': '12',
  'vaccine-expiry-year': '2033',
  'diluent-batch-number': '1212',
  'diluent-expiry-month': '01',
  'diluent-expiry-year': '2027'
}

describe('all cattle vaccinated', () => {
  let server
  let cookies

  async function request(options) {
    const response = await server.inject({
      ...options,
      headers: { ...options.headers, cookie: [...cookies.values()].join('; ') }
    })
    for (const header of response.headers['set-cookie'] ?? []) {
      const [cookie] = header.split(';')
      const separator = cookie.indexOf('=')
      if (separator > 0) {
        cookies.set(cookie.slice(0, separator), cookie)
      }
    }
    return response
  }

  function post(
    url,
    page,
    values,
    crumb = load(page.result)('input[name="crumb"]').val()
  ) {
    const fields = new URLSearchParams(values)
    if (crumb !== null) {
      fields.set('crumb', crumb)
    }

    return request({
      method: 'POST',
      url,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      payload: fields.toString()
    })
  }

  async function openQuestion(query = '', batch = batchValues) {
    const datePage = await request({ url: dateUrl })
    const savedDate = await post(dateUrl, datePage, dateValues)
    expect(savedDate.headers.location).toBe(batchDetailsUrl)

    const batchPage = await request({ url: batchDetailsUrl })
    const savedBatch = await post(batchDetailsUrl, batchPage, batch)
    expect(savedBatch.headers.location).toBe(pageUrl)

    return request({ url: `${pageUrl}${query}` })
  }

  async function openCheckAnswers(query = '', batch = batchValues) {
    const question = await openQuestion('', batch)
    const saved = await post(pageUrl, question, {
      'all-cattle-vaccinated': 'yes',
      action: 'continue'
    })
    expect(saved.statusCode).toBe(303)
    expect(saved.headers.location).toBe(checkAnswersUrl)

    return request({ url: checkAnswersUrl + query })
  }

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  beforeEach(() => {
    cookies = new Map()
    backendRequest.mockReset()
    backendRequest.mockResolvedValue({
      cph: { locationName: 'Tarbh Farm' },
      cphName: 'Tarbh Farm',
      cattle: [
        { id: 'a01000000000001', earTag: 'UK977985345673' },
        {
          id: 'a01000000000002',
          earTag: 'UK977985345674',
          lastVaccination: { cattleBCG: '2020-09-12' }
        },
        {
          id: 'a01000000000003',
          earTag: 'UK977985345675',
          lastVaccination: { cattleBCG: '2020-02-12' }
        }
      ]
    })
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('opens from batch details and shows the farm, date, options and a crumb', async () => {
    const page = await openQuestion()
    const $page = load(page.result)
    const form = $page(`form[action="${pageUrl}"]`)

    expect(page.statusCode).toBe(statusCodes.ok)
    expect(backendRequest).toHaveBeenLastCalledWith(
      '/workorders/BTBWOV-00002/work-lists/list-1'
    )
    expect($page('h1').text()).toContain(
      'Were all cattle vaccinated on 12 October 2020?'
    )
    expect($page('.govuk-caption-l').text()).toBe(
      'Report bTB vaccination for Tarbh Farm'
    )
    expect($page('.govuk-back-link').attr('href')).toBe(batchDetailsUrl)
    expect(
      form
        .find('label')
        .map((_, label) => $page(label).text().trim())
        .get()
    ).toEqual(['Yes', 'No'])
    expect(form.find('input:checked')).toHaveLength(0)
    expect(form.find('input[name="crumb"]').val()).toBeTruthy()
    expect($page('form + details summary').text().trim()).toBe(
      'Contact us for help'
    )
  })

  test('shows the question, date and options in Welsh', async () => {
    const page = await openQuestion('?lang=cy')
    const $page = load(page.result)

    expect($page('h1').text()).toContain(
      'A gafodd yr holl wartheg eu brechu ar 12 Hydref 2020?'
    )
    expect($page('label[for="all-cattle-vaccinated"]').text().trim()).toBe('Do')
    expect($page('label[for="all-cattle-vaccinated-2"]').text().trim()).toBe(
      'Naddo'
    )
  })

  test.each(['yes', 'no'])(
    'keeps the %s answer in the work list draft',
    async (answer) => {
      const page = await openQuestion()
      const saved = await post(pageUrl, page, {
        'all-cattle-vaccinated': answer
      })
      expect(saved.statusCode).toBe(303)
      expect(saved.headers.location).toBe(
        answer === 'yes' ? checkAnswersUrl : selectCattleUrl
      )

      const resumed = await request({ url: pageUrl })
      expect(
        load(resumed.result)(
          'input[name="all-cattle-vaccinated"]:checked'
        ).val()
      ).toBe(answer)

      const otherWorkList = await request({
        url: pageUrl.replace('list-1', 'list-2')
      })
      expect(otherWorkList.headers.location).toBe(
        dateUrl.replace('list-1', 'list-2')
      )
    }
  )

  test('shows the vaccine details and status of each animal on the work list', async () => {
    const page = await openCheckAnswers()
    const $page = load(page.result)
    const details = Object.fromEntries(
      $page('.govuk-summary-list__row')
        .map((_, row) => [
          [
            $page(row).find('dt').text().trim(),
            $page(row).find('.govuk-summary-list__value').text().trim()
          ]
        ])
        .get()
    )

    expect(page.statusCode).toBe(statusCodes.ok)
    expect($page('h1').text()).toBe(
      'Check your answers before submitting vaccination details'
    )
    expect($page('.govuk-caption-l').text()).toBe(
      'Report bTB vaccination for Tarbh Farm'
    )
    expect(details).toMatchObject({
      'Date of vaccination': '12 October 2020',
      'Is the job complete?': 'Yes',
      'Vaccine batch number': '125007G',
      'Batch expiry date': 'December 2033',
      'Diluent number': '1212',
      'Diluent expiry date': 'January 2027',
      'Vaccinated cattle': '2',
      'Ineligible cattle': '1',
      '1 UK 977985 345673': 'Vaccinated',
      '2 UK 977985 345674':
        'Not eligible: earliest vaccination date 12/05/2021',
      '3 UK 977985 345675': 'Vaccinated'
    })
    expect($page('.govuk-back-link').attr('href')).toBe(pageUrl)
    expect(
      $page('.govuk-summary-list__actions a[aria-disabled="true"]:not([href])')
    ).toHaveLength(5)
    const form = $page(`form[method="post"][action="${checkAnswersUrl}"]`)
    expect(form.find('input[name="crumb"]').val()).toBeTruthy()
    expect(form.find('button[type="submit"]:enabled').text().trim()).toBe(
      'Submit vaccination details'
    )
    expect($page('a.govuk-button--secondary').attr('href')).toBe(taskListUrl)
  })

  function submitReview(page, crumb) {
    return post(
      checkAnswersUrl,
      page,
      { reviewKey: load(page.result)('[name="reviewKey"]').val() },
      crumb
    )
  }

  test.each([true, false])(
    'submits the reviewed cattle and batches (diluent %s)',
    async (withDiluent) => {
      const batch = withDiluent
        ? batchValues
        : Object.fromEntries(
            Object.entries(batchValues).filter(([key]) =>
              key.startsWith('vaccine-')
            )
          )
      const review = await openCheckAnswers('', batch)
      if (!withDiluent) {
        expect(
          load(review.result)('.govuk-summary-list__value').text()
        ).toContain('Not provided')
      }
      backendRequest.mockClear().mockResolvedValueOnce({ id: 'visit-1' })
      const saved = await submitReview(review)
      expect(backendRequest).toHaveBeenCalledExactlyOnceWith(
        '/workorders/BTBWOV-00002/work-lists/list-1/vaccination-reports',
        {
          method: 'POST',
          body: {
            vaccinationDate: '2020-10-12',
            vaccine: { number: '125007G', expiry: '2033-12' },
            ...(withDiluent
              ? { diluent: { number: '1212', expiry: '2027-01' } }
              : {}),
            animalIds: ['a01000000000001', 'a01000000000003']
          }
        }
      )
      expect(saved.statusCode).toBe(303)
      expect(saved.headers.location).toBe(`${reportUrl}/confirmation`)
      const confirmation = await request({ url: saved.headers.location })
      expect(load(confirmation.result)('.govuk-panel h1').text().trim()).toBe(
        'Vaccination report submitted'
      )
      const repeated = await submitReview(review)
      expect(repeated.headers.location).toBe(saved.headers.location)
      expect(backendRequest).toHaveBeenCalledTimes(1)
    }
  )

  test('preserves the checked answers and lets the vet retry after a failed submission', async () => {
    const review = await openCheckAnswers('?lang=cy')
    backendRequest
      .mockClear()
      .mockRejectedValueOnce(new Error('Service unavailable'))
    const failed = await submitReview(review)
    expect(failed.statusCode).toBe(statusCodes.serviceUnavailable)
    const $page = load(failed.result)
    expect($page('h1').text()).toBe(load(review.result)('h1').text())
    expect($page('.govuk-error-summary').text()).toContain(
      'Rhowch gynnig arall arni'
    )
    expect($page('.govuk-summary-list__value').text()).toContain('125007G')
    expect($page('form input[name="crumb"]').val()).toBeTruthy()
    expect($page('title').text()).toContain('Gwall')
    expect(backendRequest).toHaveBeenCalledTimes(1)
    expect(
      (await request({ url: `${reportUrl}/confirmation` })).headers.location
    ).toBe(checkAnswersUrl)
    backendRequest.mockResolvedValueOnce({ id: 'visit-1' })
    expect((await submitReview(failed)).headers.location).toBe(
      `${reportUrl}/confirmation`
    )
  })

  test.each([null, 'invalid'])(
    'rejects report submission with crumb %s',
    async (crumb) => {
      const review = await openCheckAnswers()
      backendRequest.mockClear()
      expect((await submitReview(review, crumb)).statusCode).toBe(
        statusCodes.forbidden
      )
      expect(backendRequest).not.toHaveBeenCalled()
    }
  )

  test('requires a fresh review when the answers changed in another tab', async () => {
    const review = await openCheckAnswers()
    const edit = await request({ url: dateUrl })
    await post(dateUrl, edit, { ...dateValues, 'vaccination-date-day': '13' })
    backendRequest.mockClear()
    const stale = await submitReview(review)
    expect(stale.statusCode).toBe(statusCodes.conflict)
    expect(load(stale.result)('.govuk-error-summary').text()).toContain(
      'Your answers have changed'
    )
    expect(backendRequest).not.toHaveBeenCalled()
  })

  test('shows translated review labels and dates in Welsh', async () => {
    const page = await openCheckAnswers('?lang=cy')
    const $page = load(page.result)

    expect(page.statusCode).toBe(statusCodes.ok)
    expect($page('h1').text()).toBe(
      'Gwiriwch eich atebion cyn cyflwyno manylion y brechiad'
    )
    expect($page('.govuk-summary-list__value').first().text().trim()).toBe(
      '12 Hydref 2020'
    )
    expect($page('.govuk-summary-list__value').eq(3).text().trim()).toBe(
      'Rhagfyr 2033'
    )
  })

  describe('selecting vaccinated cattle', () => {
    async function openSelection(query = '') {
      const question = await openQuestion()
      const no = await post(pageUrl, question, {
        'all-cattle-vaccinated': 'no'
      })
      expect(no.headers.location).toBe(selectCattleUrl)
      return request({ url: selectCattleUrl + query })
    }

    test('loads the selection script only on populated selection sheets', async () => {
      const selector = 'script[type="module"][src$="/select-cattle-page.js"]'
      const cattle = Array.from({ length: 31 }, (_, index) => ({
        id: 'id-' + index,
        earTag: 'UK51827340' + String(index).padStart(4, '0')
      }))
      backendRequest.mockResolvedValue({ cattle })
      const first = await openSelection()
      const second = await request({ url: selectCattleUrl + '/page-2' })
      const question = await request({ url: pageUrl })

      expect(load(first.result)(selector)).toHaveLength(1)
      expect(load(second.result)(selector)).toHaveLength(1)
      expect(load(question.result)(selector)).toHaveLength(0)

      backendRequest.mockResolvedValue({ cattle: [] })
      const empty = await request({ url: selectCattleUrl })
      expect(load(empty.result)(selector)).toHaveLength(0)
    })

    test('saves one printed sheet at a time and reviews the selections from all sheets', async () => {
      const cattle = Array.from({ length: 66 }, (_, index) => ({
        id: 'id-' + index,
        earTag: 'UK51827340' + String(index).padStart(4, '0')
      }))
      cattle[30].earTag = 'UK918273400029'
      backendRequest.mockResolvedValue({
        cattle: cattle.reverse(),
        cphName: 'Tarbh Farm'
      })

      const secondUrl = selectCattleUrl + '/page-2'
      const thirdUrl = selectCattleUrl + '/page-3'
      const first = await openSelection()
      const $first = load(first.result)
      expect(first.statusCode).toBe(200)
      expect($first('h1').text()).toBe('Select all vaccinated cattle')
      const firstForm = $first(`form[action="${selectCattleUrl}"]`)
      expect(firstForm.find('input[name="crumb"]').val()).toBeTruthy()
      expect(firstForm.find('h2').text()).toBe(
        'Page 1 of 3 - cattle range 0000–0029'
      )
      expect(firstForm.find('[name="cattle"]')).toHaveLength(30)
      expect(firstForm.find('[role="status"] dd').text()).toBe('0 of 66')
      expect(firstForm.find('[name="cattle"]').last().val()).toBe('id-29')
      expect(
        firstForm.find('.app-work-list__last-four--duplicate').text()
      ).toBe('0029')
      const next = await post(selectCattleUrl, first, {
        action: 'continue',
        cattle: 'id-29'
      })
      expect(next.statusCode).toBe(303)
      expect(next.headers.location).toBe(secondUrl)

      const second = await request({ url: next.headers.location })
      const $second = load(second.result)
      const secondForm = $second(`form[action="${secondUrl}"]`)
      expect(secondForm.find('h2').text()).toBe(
        'Page 2 of 3 - cattle range 0029–0064'
      )
      expect(secondForm.find('[name="cattle"]')).toHaveLength(35)
      expect(secondForm.find('[name="cattle"]').first().val()).toBe('id-30')
      expect(
        secondForm.find('.app-work-list__last-four--duplicate').text()
      ).toBe('0029')
      expect(secondForm.find('input[name="crumb"]').val()).toBeTruthy()
      expect($second('.govuk-back-link').attr('href')).toBe(selectCattleUrl)
      const offPage = await post(secondUrl, second, {
        action: 'continue',
        cattle: 'id-29'
      })
      expect(offPage.statusCode).toBe(statusCodes.badRequest)
      for (const crumb of [null, 'invalid']) {
        expect(
          (await post(secondUrl, second, { action: 'continue' }, crumb))
            .statusCode
        ).toBe(statusCodes.forbidden)
      }

      const later = await post(secondUrl, second, {
        action: 'save-for-later',
        cattle: 'id-30'
      })
      expect(later.headers.location).toBe(taskListUrl)
      const revisited = await request({ url: selectCattleUrl })
      expect(load(revisited.result)('[name="cattle"]:checked').val()).toBe(
        'id-29'
      )
      await post(selectCattleUrl, revisited, { action: 'continue' })
      const resumed = await request({ url: secondUrl })
      expect(load(resumed.result)('[name="cattle"]:checked').val()).toBe(
        'id-30'
      )
      const saved = await post(secondUrl, resumed, {
        action: 'continue',
        cattle: 'id-30'
      })
      expect(saved.headers.location).toBe(thirdUrl)

      const third = await request({ url: thirdUrl })
      const $third = load(third.result)
      expect($third('form h2').text()).toBe(
        'Page 3 of 3 - cattle range 0065–0065'
      )
      expect($third('[name="cattle"]')).toHaveLength(1)
      expect($third('.govuk-back-link').attr('href')).toBe(secondUrl)
      const finished = await post(thirdUrl, third, {
        action: 'continue',
        cattle: 'id-65'
      })
      expect(finished.headers.location).toBe(checkAnswersUrl)
      const review = await request({ url: finished.headers.location })
      expect(load(review.result)('.govuk-back-link').attr('href')).toBe(
        thirdUrl
      )
      backendRequest.mockClear().mockResolvedValueOnce({ id: 'visit-1' })
      expect((await submitReview(review)).headers.location).toBe(
        reportUrl + '/confirmation'
      )
      expect(backendRequest).toHaveBeenCalledExactlyOnceWith(
        '/workorders/BTBWOV-00002/work-lists/list-1/vaccination-reports',
        {
          method: 'POST',
          body: expect.objectContaining({ animalIds: ['id-30', 'id-65'] })
        }
      )
    })

    test('renders a single sheet of a work list with over 1,000 cattle', async () => {
      const cattle = Array.from({ length: 1001 }, (_, index) => ({
        id: 'id-' + index,
        earTag: 'UK51827340' + String(index).padStart(4, '0')
      }))
      backendRequest.mockResolvedValue({ cphName: 'Tarbh Farm', cattle })
      const first = await openSelection()
      const $first = load(first.result)
      expect($first('[name="cattle"]')).toHaveLength(30)
      const links = (nav) =>
        nav
          .find('li')
          .map((_, item) => $first(item).text().trim())
          .get()
      const [top, bottom] = $first('nav.govuk-pagination').toArray()
      for (const nav of [top, bottom]) {
        expect(links($first(nav))).toEqual(['1', '2', '⋯', '29'])
        expect($first(nav).find('[aria-current="page"]').attr('href')).toBe(
          selectCattleUrl
        )
        expect($first(nav).find('[rel="prev"]')).toHaveLength(0)
        expect($first(nav).find('[rel="next"]').attr('href')).toBe(
          selectCattleUrl + '/page-2'
        )
      }
      const middle = load(
        (await request({ url: selectCattleUrl + '/page-7?lang=cy' })).result
      )
      const nav = middle('form nav').first()
      expect(links(nav)).toEqual(['1', '⋯', '6', '7', '8', '⋯', '29'])
      expect(nav.find('[aria-current="page"]').attr('aria-label')).toBe(
        'Tudalen 7'
      )
      const last = await request({ url: selectCattleUrl + '/page-29' })
      const $ = load(last.result)
      expect($('form h2').text()).toContain('0975–1000')
      expect($('form nav [rel="next"]')).toHaveLength(0)
      expect($('[name="cattle"]')).toHaveLength(26)
    })

    test('accepts a save from an older all-sheets form', async () => {
      const cattle = Array.from({ length: 1001 }, (_, index) => ({
        id: 'id-' + index,
        earTag: 'UK51827340' + String(index).padStart(4, '0')
      }))
      backendRequest.mockResolvedValue({ cphName: 'Tarbh Farm', cattle })
      const page = await openSelection()
      const form = load(page.result)('form[data-select-cattle]')
      const fullUrl = selectCattleUrl + '?view=all'
      const values = new FormData()
      values.set('crumb', form.find('[name="crumb"]').val())
      for (const animal of cattle) {
        values.append('cattle', animal.id)
      }
      values.set('action', 'continue')
      const body = new Response(values)
      const saved = await request({
        method: 'POST',
        url: fullUrl,
        headers: { 'content-type': body.headers.get('content-type') },
        payload: Buffer.from(await body.arrayBuffer())
      })
      expect(saved.headers.location).toBe(checkAnswersUrl)
      const restored = await request({ url: fullUrl })
      expect(load(restored.result)('[name="cattle"]:checked')).toHaveLength(30)
      expect(load(restored.result)('[role="status"] dd').text()).toBe(
        '1001 of 1001'
      )
    })

    test('a cross-sheet search saves the current ticks and selects only the chosen eligible animal', async () => {
      const cattle = Array.from({ length: 32 }, (_, index) => ({
        id: 'id-' + index,
        earTag: 'UK51827340' + String(index).padStart(4, '0')
      }))
      cattle[30].earTag = 'UK918273400029'
      cattle[31].lastVaccination = { cattleBCG: '2020-09-12' }
      backendRequest.mockResolvedValue({ cphName: 'Tarbh Farm', cattle })
      const first = await openSelection()
      const $ = load(first.result)
      const tags = JSON.parse($('[data-ear-tags]').attr('data-ear-tags'))
      expect(tags[30]).toEqual({ label: 'UK 918273 400029', key: 'id-30' })
      const secondUrl = selectCattleUrl + '/page-2'
      const choice = { cattle: 'id-0', pick: '31', pickKey: 'id-30' }
      for (const crumb of [null, 'invalid']) {
        expect(
          (await post(selectCattleUrl, first, choice, crumb)).statusCode
        ).toBe(403)
      }
      for (const invalid of [{ pick: '33' }, { pickKey: 'id-31' }]) {
        expect(
          (await post(selectCattleUrl, first, { ...choice, ...invalid }))
            .statusCode
        ).toBe(400)
      }
      const chosen = await post(selectCattleUrl, first, choice)
      expect(chosen.statusCode).toBe(303)
      expect(chosen.headers.location).toBe(secondUrl + '#animal-31')
      const second = await request({ url: secondUrl })
      expect(load(second.result)('[name="cattle"]:checked').val()).toBe('id-30')
      expect(load(second.result)('[role="status"] dd').text()).toBe('2 of 31')
      expect(
        (
          await post(selectCattleUrl, first, {
            cattle: 'id-0',
            pick: '32',
            pickKey: ''
          })
        ).headers.location
      ).toBe(secondUrl + '#row-32')
      const revisited = await request({ url: selectCattleUrl })
      expect(load(revisited.result)('[name="cattle"]:checked').val()).toBe(
        'id-0'
      )
      expect(load(revisited.result)('[role="status"] dd').text()).toBe(
        '2 of 31'
      )
      expect(
        (
          await post(selectCattleUrl, revisited, {
            action: 'review',
            cattle: 'id-0'
          })
        ).headers.location
      ).toBe(checkAnswersUrl)
      const review = await request({ url: checkAnswersUrl })
      expect(review.statusCode).toBe(200)
    })

    test('rejects invalid and out-of-range sheet URLs on both display and save', async () => {
      const page = await openSelection()
      for (const suffix of ['/page-0', '/page-two', '/page-2']) {
        const url = selectCattleUrl + suffix
        expect((await request({ url })).statusCode).toBe(statusCodes.notFound)
        expect((await post(url, page, { action: 'continue' })).statusCode).toBe(
          statusCodes.notFound
        )
      }
      expect((await request({ url: checkAnswersUrl })).headers.location).toBe(
        selectCattleUrl
      )
    })

    test('allows an empty work list to continue from its first page', async () => {
      backendRequest.mockResolvedValue({ cphName: 'Tarbh Farm', cattle: [] })
      const page = await openSelection()
      expect(page.statusCode).toBe(200)
      expect(load(page.result)('[name="cattle"]')).toHaveLength(0)
      const saved = await post(selectCattleUrl, page, { action: 'continue' })
      expect(saved.headers.location).toBe(checkAnswersUrl)
    })

    test('restores selections after autosave and save for later, including deselection', async () => {
      const page = await openSelection('?lang=cy')
      const $ = load(page.result)
      expect($('h1').text()).toBe('Dewiswch yr holl wartheg sydd wedi’u brechu')
      expect($('[name="cattle"]:disabled').val()).toBe('a01000000000002')
      expect($('[role="status"] dd').text()).toBe('0 o 2')
      const crumb = $('[name="crumb"]').val()
      const first = 'a01000000000001'
      const last = 'a01000000000003'
      const save = (cattle, deselected = []) =>
        request({
          method: 'POST',
          url: selectCattleUrl,
          payload: { action: 'autosave', cattle, deselected, crumb }
        })
      expect((await save([first])).statusCode).toBe(204)
      expect((await save([last])).statusCode).toBe(204)
      const both = await request({ url: selectCattleUrl })
      expect(load(both.result)('[name="cattle"]:checked')).toHaveLength(2)
      expect((await save([], [first])).statusCode).toBe(204)
      const restored = await request({ url: selectCattleUrl })
      expect(
        load(restored.result)('[name="cattle"]:checked')
          .map((_, box) => box.attribs.value)
          .get()
      ).toEqual([last])
      const later = await post(selectCattleUrl, restored, {
        action: 'save-for-later',
        cattle: first
      })
      expect(later.headers.location).toBe(taskListUrl)
      const resumed = await request({ url: selectCattleUrl })
      expect(load(resumed.result)('[name="cattle"]:checked').val()).toBe(first)
    })

    test.each(['autosave', 'continue', 'review', 'save-for-later'])(
      'protects %s with a crumb',
      async (action) => {
        const page = await openSelection()
        for (const crumb of [null, 'invalid']) {
          expect(
            (await post(selectCattleUrl, page, { action }, crumb)).statusCode
          ).toBe(403)
        }
      }
    )

    test('rejects invalid submissions without changing saved ticks', async () => {
      const page = await openSelection()
      const first = 'a01000000000001'
      const last = 'a01000000000003'
      await post(selectCattleUrl, page, { action: 'autosave', cattle: first })

      for (const fields of [
        { action: 'unknown', pick: '1', pickKey: first },
        { action: 'autosave', deselected: 'from-another-work-list' },
        { pick: '0', pickKey: first }
      ]) {
        const response = await post(selectCattleUrl, page, {
          cattle: last,
          ...fields
        })
        expect(response.statusCode).toBe(statusCodes.badRequest)
      }
      const restored = await request({ url: selectCattleUrl })
      const checked = load(restored.result)('[name="cattle"]:checked')
      expect(checked).toHaveLength(1)
      expect(checked.val()).toBe(first)
    })

    test('keeps ineligible and unlisted animals out of the draft', async () => {
      const page = await openSelection()
      for (const cattle of ['a01000000000002', 'from-another-work-list']) {
        expect(
          (await post(selectCattleUrl, page, { action: 'continue', cattle }))
            .statusCode
        ).toBe(400)
      }
      expect((await request({ url: checkAnswersUrl })).headers.location).toBe(
        selectCattleUrl
      )
    })

    test('reviews the three possible statuses and submits only the selected animal', async () => {
      const page = await openSelection()
      const saved = await post(selectCattleUrl, page, {
        action: 'continue',
        cattle: 'a01000000000003'
      })
      expect(saved.headers.location).toBe(checkAnswersUrl)
      const review = await request({ url: checkAnswersUrl })
      const $ = load(review.result)
      expect(
        $('.app-vaccination-review dd.govuk-summary-list__value')
          .map((_, el) => $(el).text())
          .get()
      ).toEqual([
        'Not vaccinated',
        'Not eligible: earliest vaccination date 12/05/2021',
        'Vaccinated'
      ])
      expect($('.govuk-back-link').attr('href')).toBe(selectCattleUrl)
      expect(
        $('.govuk-summary-list__value').filter(
          (_, el) => $(el).text().trim() === '1'
        )
      ).toHaveLength(2)
      backendRequest.mockClear().mockResolvedValueOnce({ id: 'visit-1' })
      expect((await submitReview(review)).headers.location).toBe(
        reportUrl + '/confirmation'
      )
      expect(backendRequest).toHaveBeenCalledExactlyOnceWith(
        '/workorders/BTBWOV-00002/work-lists/list-1/vaccination-reports',
        {
          method: 'POST',
          body: expect.objectContaining({ animalIds: ['a01000000000003'] })
        }
      )
    })
  })

  test.each([
    {
      stepUrl: dateUrl,
      linkText: 'Change date of vaccination',
      field: 'vaccination-date-day',
      given: '12',
      values: dateValues,
      changed: '13',
      updated: '13 October 2020'
    },
    {
      stepUrl: batchDetailsUrl,
      linkText: 'Change vaccine and diluent batch details',
      field: 'diluent-batch-number',
      given: '1212',
      values: batchValues,
      changed: 'DIL-42',
      updated: 'DIL-42'
    }
  ])(
    'returns to the review after changing $field',
    async ({ stepUrl, linkText, field, given, values, changed, updated }) => {
      const page = await openCheckAnswers()
      const $page = load(page.result)
      const link = $page('.govuk-summary-list__actions a[href]').filter(
        (_, element) => $page(element).text().trim() === linkText
      )
      const editUrl = link.attr('href')
      expect(editUrl).toBe(stepUrl + '?from=check-answers')

      const edit = await request({ url: editUrl })
      const $edit = load(edit.result)
      expect(edit.statusCode).toBe(statusCodes.ok)
      expect($edit('.govuk-back-link').attr('href')).toBe(checkAnswersUrl)
      expect(
        $edit(`form[action="${editUrl}"] input[name="${field}"]`).val()
      ).toBe(given)
      expect(
        $edit(`form[action="${editUrl}"] input[name="crumb"]`).val()
      ).toBeTruthy()

      const rejected = await post(
        editUrl,
        edit,
        { ...values, [field]: changed },
        null
      )
      expect(rejected.statusCode).toBe(statusCodes.forbidden)

      const invalidEdit = await post(editUrl, edit, {
        ...values,
        [field]: ''
      })
      expect(invalidEdit.statusCode).toBe(statusCodes.badRequest)
      expect(
        load(invalidEdit.result)(`form[action="${editUrl}"]`)
      ).toHaveLength(1)

      const saved = await post(editUrl, invalidEdit, {
        ...values,
        [field]: changed
      })
      expect(saved.statusCode).toBe(303)
      expect(saved.headers.location).toBe(checkAnswersUrl)

      const review = await request({ url: saved.headers.location })
      expect(
        load(review.result)('.govuk-summary-list__value').text()
      ).toContain(updated)
    }
  )

  test('redirects to the first incomplete step, including cattle selection', async () => {
    const initialReview = await request({ url: checkAnswersUrl })
    expect(initialReview.headers.location).toBe(dateUrl)

    const date = await request({ url: dateUrl })
    await post(dateUrl, date, dateValues)
    const reviewWithoutBatch = await request({ url: checkAnswersUrl })
    expect(reviewWithoutBatch.headers.location).toBe(batchDetailsUrl)

    const batch = await request({ url: batchDetailsUrl })
    await post(batchDetailsUrl, batch, batchValues)
    const question = await request({ url: pageUrl })
    await post(pageUrl, question, { 'all-cattle-vaccinated': 'no' })
    const incompleteReview = await request({ url: checkAnswersUrl })
    expect(incompleteReview.headers.location).toBe(selectCattleUrl)
  })

  test.each([
    [404, 404],
    [502, 500]
  ])(
    'handles a work list request that fails with %i',
    async (upstreamStatus, pageStatus) => {
      await openCheckAnswers()
      backendRequest.mockRejectedValueOnce(
        Object.assign(new Error('Work list request failed'), {
          statusCode: upstreamStatus
        })
      )

      const page = await request({ url: checkAnswersUrl })

      expect(page.statusCode).toBe(pageStatus)
      expect(load(page.result)('h1').text()).not.toContain('Check your answers')
    }
  )

  test('saves a Yes answer for later and returns to the task list', async () => {
    const question = await openQuestion()
    const saved = await post(pageUrl, question, {
      'all-cattle-vaccinated': 'yes',
      action: 'save-for-later'
    })

    expect(saved.statusCode).toBe(303)
    expect(saved.headers.location).toBe(taskListUrl)
    expect((await request({ url: checkAnswersUrl })).statusCode).toBe(
      statusCodes.ok
    )
  })

  test.each([
    { answers: [] },
    { answers: ['unknown'] },
    { answers: ['yes', 'no'] }
  ])('shows a linked error for answers $answers', async ({ answers }) => {
    const page = await openQuestion()
    const response = await post(
      pageUrl,
      page,
      answers.map((answer) => ['all-cattle-vaccinated', answer])
    )
    const $page = load(response.result)
    const errorLink = $page('.govuk-error-summary__list a')

    expect(response.statusCode).toBe(statusCodes.badRequest)
    expect(errorLink.text()).toBe('Select yes if all cattle were vaccinated')
    expect(errorLink.attr('href')).toBe('#all-cattle-vaccinated')
    expect($page(errorLink.attr('href')).attr('type')).toBe('radio')
    expect($page('fieldset').attr('aria-describedby')).toContain(
      'all-cattle-vaccinated-error'
    )
    expect($page('head title').text().trim()).toMatch(/^Error:/)
  })

  test('can return to the task list with an unanswered question', async () => {
    const page = await openQuestion()
    const saved = await post(pageUrl, page, { action: 'save-for-later' })
    expect(saved.statusCode).toBe(303)
    expect(saved.headers.location).toBe(taskListUrl)

    const resumed = await request({ url: pageUrl })
    expect(
      load(resumed.result)('input[name="all-cattle-vaccinated"]:checked')
    ).toHaveLength(0)
  })

  test.each([null, 'invalid'])('rejects crumb %s', async (crumb) => {
    const page = await openQuestion()
    backendRequest.mockClear()
    const response = await post(
      pageUrl,
      page,
      { 'all-cattle-vaccinated': 'yes' },
      crumb
    )

    expect(response.statusCode).toBe(statusCodes.forbidden)
    expect(backendRequest).not.toHaveBeenCalled()
  })

  test('returns 404 for a work list that does not exist', async () => {
    backendRequest.mockRejectedValue(
      Object.assign(new Error('Work list not found'), {
        statusCode: statusCodes.notFound
      })
    )

    const response = await request({ url: pageUrl })

    expect(response.statusCode).toBe(statusCodes.notFound)
  })
})
