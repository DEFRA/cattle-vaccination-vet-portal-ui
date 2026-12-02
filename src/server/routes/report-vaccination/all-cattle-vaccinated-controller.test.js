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

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  beforeEach(() => {
    cookies = new Map()
    backendRequest.mockReset()
    backendRequest.mockResolvedValue({
      cph: { locationName: 'Tarbh Farm' },
      cphName: 'Tarbh Farm'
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
      expect(saved.headers.location).toBe(taskListUrl)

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
