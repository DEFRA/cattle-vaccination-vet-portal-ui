import { load } from 'cheerio'

import { createServer } from '#/server/server.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { backendRequest } from '#/server/common/helpers/backend-client.js'

vi.mock('#/server/common/helpers/backend-client.js', () => ({
  backendRequest: vi.fn()
}))

const taskListUrl = '/work-orders/BTBWOV-00002'
const pageUrl = `${taskListUrl}/work-lists/a0rAd00001WeaTFIAZ/report-vaccination/vaccine-batch-details`
const validValues = {
  'vaccine-batch-number': ' 125007G ',
  'vaccine-expiry-month': 'Rhagfyr',
  'vaccine-expiry-year': '2033',
  'diluent-batch-number': '1212',
  'diluent-expiry-month': 'Jan',
  'diluent-expiry-year': '2027'
}

function cookiesFrom(page) {
  return (page.headers['set-cookie'] ?? [])
    .map((header) => header.split(';')[0])
    .join('; ')
}

function submitBatch(
  server,
  page,
  fields,
  crumb = load(page.result)('input[name="crumb"]').val()
) {
  return server.inject({
    method: 'POST',
    url: pageUrl,
    headers: {
      cookie: cookiesFrom(page),
      'content-type': 'application/x-www-form-urlencoded'
    },
    payload: new URLSearchParams({
      ...fields,
      ...(crumb === null ? {} : { crumb })
    }).toString()
  })
}

describe('vaccine batch details', () => {
  let server

  beforeAll(async () => {
    server = await createServer()
    await server.initialize()
  })

  beforeEach(() => {
    backendRequest.mockReset()
    backendRequest.mockResolvedValue({
      cph: { locationName: 'Odds Farm Park' }
    })
  })

  afterAll(async () => {
    await server.stop({ timeout: 0 })
  })

  test('shows the Welsh form, a back link and a CSRF crumb', async () => {
    const response = await server.inject(`${pageUrl}?lang=cy`)
    const $page = load(response.result)

    expect(response.statusCode).toBe(statusCodes.ok)
    expect(backendRequest).toHaveBeenCalledWith('/workorders/BTBWOV-00002')
    expect($page('h1').text()).toBe('Nodwch fanylion swp y brechlyn')
    expect($page('.govuk-details__summary-text').text().trim()).toBe(
      'Cysylltwch â ni am help'
    )
    expect($page('.govuk-caption-l').text()).toContain('Odds Farm Park')
    expect($page('.govuk-back-link').attr('href')).toBe(
      pageUrl.replace(/\/vaccine-batch-details$/, '/date')
    )
    expect(
      $page(`form[action="${pageUrl}"] input[name="crumb"]`).val()
    ).toBeTruthy()
    expect(
      $page('form .govuk-input')
        .map((_, input) => $page(input).attr('name'))
        .get()
    ).toEqual(Object.keys(validValues))
  })

  test('shows expandable contact details below the form', async () => {
    const page = await server.inject(pageUrl)
    const $page = load(page.result)
    const help = $page('form + details.govuk-details')

    expect(help.is('[open]')).toBe(false)
    expect(help.find('summary').text().trim()).toBe('Contact us for help')
    expect(help.find('.govuk-details__text').text()).toContain(
      'If you have a question about the bTB vaccination programme'
    )
  })

  test('saves valid batch numbers and normalised expiry dates in the draft', async () => {
    const page = await server.inject(pageUrl)
    const saved = await submitBatch(server, page, validValues)

    expect(saved.statusCode).toBe(303)
    expect(saved.headers.location).toBe(
      pageUrl.replace(/\/vaccine-batch-details$/, '/all-cattle-vaccinated')
    )

    const revisited = await server.inject({
      url: pageUrl,
      headers: { cookie: cookiesFrom(saved) }
    })
    const $page = load(revisited.result)

    expect($page('#vaccine-batch-number').val()).toBe('125007G')
    expect($page('#vaccine-expiry-month').val()).toBe('12')
    expect($page('#vaccine-expiry-year').val()).toBe('2033')
    expect($page('#diluent-batch-number').val()).toBe('1212')
    expect($page('#diluent-expiry-month').val()).toBe('01')
    expect($page('#diluent-expiry-year').val()).toBe('2027')
  })

  test('reports errors against the affected fields and retains the entered values', async () => {
    const page = await server.inject(pageUrl)
    const response = await submitBatch(server, page, {
      ...validValues,
      'vaccine-batch-number': ' ',
      'vaccine-expiry-year': '',
      'diluent-expiry-month': '13'
    })
    const $page = load(response.result)

    expect(response.statusCode).toBe(statusCodes.badRequest)
    expect(
      $page('.govuk-error-summary__list a')
        .map((_, link) => $page(link).attr('href'))
        .get()
    ).toEqual([
      '#vaccine-batch-number',
      '#vaccine-expiry-year',
      '#diluent-expiry-month'
    ])
    expect($page('.govuk-input--error')).toHaveLength(3)
    expect($page('#diluent-expiry-month').val()).toBe('13')
    expect($page('#vaccine-expiry-month').val()).toBe('Rhagfyr')
  })

  test('save and continue later keeps an incomplete draft', async () => {
    const page = await server.inject(pageUrl)
    const saved = await submitBatch(server, page, {
      'vaccine-batch-number': '121',
      'vaccine-expiry-month': 'D',
      action: 'save-for-later'
    })

    expect(saved.statusCode).toBe(303)
    expect(saved.headers.location).toBe(taskListUrl)

    const revisited = await server.inject({
      url: pageUrl,
      headers: { cookie: cookiesFrom(saved) }
    })
    const $page = load(revisited.result)

    expect($page('#vaccine-batch-number').val()).toBe('121')
    expect($page('#vaccine-expiry-month').val()).toBe('D')
    expect($page('#vaccine-expiry-year').val()).toBe('')
  })

  test.each([null, 'invalid'])('rejects crumb %s', async (crumb) => {
    const page = await server.inject(pageUrl)
    backendRequest.mockClear()
    const response = await submitBatch(server, page, validValues, crumb)

    expect(response.statusCode).toBe(statusCodes.forbidden)
    expect(backendRequest).not.toHaveBeenCalled()
  })

  test('returns 404 when the work order does not exist', async () => {
    const error = new Error('Work order not found')
    error.statusCode = statusCodes.notFound
    backendRequest.mockRejectedValue(error)

    const response = await server.inject(pageUrl)

    expect(response.statusCode).toBe(statusCodes.notFound)
  })
})
