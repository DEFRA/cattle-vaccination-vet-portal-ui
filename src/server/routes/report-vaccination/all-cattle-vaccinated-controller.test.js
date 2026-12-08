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

  async function openQuestion(query = '') {
    const datePage = await request({ url: dateUrl })
    const savedDate = await post(dateUrl, datePage, dateValues)
    expect(savedDate.headers.location).toBe(batchDetailsUrl)

    const batchPage = await request({ url: batchDetailsUrl })
    const savedBatch = await post(batchDetailsUrl, batchPage, batchValues)
    expect(savedBatch.headers.location).toBe(pageUrl)

    return request({ url: `${pageUrl}${query}` })
  }

  async function openCheckAnswers(query = '') {
    const question = await openQuestion()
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
        { earTag: 'UK977985345673' },
        {
          earTag: 'UK977985345674',
          lastVaccination: { cattleBCG: '2020-09-12' }
        },
        {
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
        answer === 'yes' ? checkAnswersUrl : taskListUrl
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
    expect($page('button[disabled]').text().trim()).toBe(
      'Submit vaccination details'
    )
    expect($page('a.govuk-button--secondary').attr('href')).toBe(taskListUrl)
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

  test('redirects to the first incomplete step and only reviews a Yes answer', async () => {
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
    const unsupportedReview = await request({ url: checkAnswersUrl })
    expect(unsupportedReview.headers.location).toBe(pageUrl)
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
