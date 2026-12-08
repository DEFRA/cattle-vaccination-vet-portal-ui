import { statusCodes } from '#/server/common/constants/status-codes.js'
import { backendRequest } from '#/server/common/helpers/backend-client.js'
import { monthYearParts } from '#/server/common/validation/date-parts.js'
import { getVaccinationReportUrls } from './vaccination-report-urls.js'

const pageKey = 'pages.vaccineBatchDetails'
const sessionKey = 'vaccinationBatchDetailsDrafts'
const expiryParts = ['month', 'year']
const batchFields = ['vaccine', 'diluent'].map((type) => {
  const expiryId = `${type}-expiry`

  return {
    type,
    numberId: `${type}-batch-number`,
    expiryId,
    expiryFields: expiryParts.map((part) => `${expiryId}-${part}`),
    expirySchema: monthYearParts({ namePrefix: expiryId }).unknown()
  }
})

function formValues(payload = {}) {
  const fieldIds = batchFields.flatMap(({ numberId, expiryFields }) => [
    numberId,
    ...expiryFields
  ])

  return Object.fromEntries(
    fieldIds.map((id) => [
      id,
      typeof payload[id] === 'string' ? payload[id] : ''
    ])
  )
}

function validateExpiry(request, batch, values) {
  const { type, expirySchema, expiryFields } = batch
  const { error, value } = expirySchema.validate(values, {
    abortEarly: false
  })

  if (!error) {
    return { value }
  }

  const invalidFields = error.details.map(({ path }) => path[0])
  const [firstError] = error.details
  let errorKey = 'invalidExpiry'
  if (error.details.every(({ type }) => type === 'any.required')) {
    if (invalidFields.length === expiryFields.length) {
      errorKey = 'requiredExpiry'
    } else {
      errorKey =
        firstError.path[0] === expiryFields[0] ? 'missingMonth' : 'missingYear'
    }
  }

  return {
    errorMessage: request.t(`${pageKey}.${type}.${errorKey}`),
    invalidFields
  }
}

function isOmittedDiluent({ type, numberId, expiryFields }, values) {
  return (
    type === 'diluent' &&
    [numberId, ...expiryFields].every((id) => !values[id].trim())
  )
}

function buildForm(request, values, validate) {
  const errorList = []
  const savedValues = { ...values }

  const batches = batchFields.map((batch) => {
    const { type, numberId, expiryId, expiryFields } = batch
    const number = values[numberId].trim()
    const validateBatch = validate && !isOmittedDiluent(batch, values)
    let numberError
    if (validateBatch && !number) {
      numberError = request.t(`${pageKey}.${type}.requiredNumber`)
    } else if (validateBatch && number.length > 80) {
      numberError = request.t(`${pageKey}.numberTooLong`)
    }
    const expiry = validateBatch ? validateExpiry(request, batch, values) : {}

    if (numberError) {
      errorList.push({ text: numberError, href: `#${numberId}` })
    }

    if (expiry.errorMessage) {
      errorList.push({
        text: expiry.errorMessage,
        href: `#${expiry.invalidFields[0]}`
      })
    } else if (validateBatch) {
      const [year, month] = expiry.value.split('-')
      savedValues[expiryFields[0]] = month
      savedValues[expiryFields[1]] = year
      savedValues[numberId] = number
    }

    return {
      numberId,
      optional: type === 'diluent',
      numberLabel: request.t(`pages.workList.${type}BatchNumber`),
      numberValue: values[numberId],
      numberError,
      expiryId,
      expiryLabel: request.t(`pages.workList.${type}ExpiryDate`),
      expiryError: expiry.errorMessage,
      expiryItems: expiryParts.map((part, index) => ({
        name: part,
        label: request.t(`dates.${part}`),
        value: values[expiryFields[index]],
        inputmode: part === 'month' ? 'text' : 'numeric',
        error: expiry.invalidFields?.includes(expiryFields[index])
      }))
    }
  })

  return { batches, errorList, savedValues }
}

export function getCompletedBatchDetails(request) {
  const { workOrderSlug, workListId } = request.params
  const drafts = request.yar.get(sessionKey)
  const values = formValues(drafts?.[workOrderSlug]?.[workListId])
  const details = {}

  for (const batch of batchFields) {
    if (isOmittedDiluent(batch, values)) {
      continue
    }
    const { type, numberId, expirySchema } = batch
    const number = values[numberId].trim()
    const { error, value: expiry } = expirySchema.validate(values)
    if (!number || number.length > 80 || error) {
      return undefined
    }

    details[type] = { number, expiry }
  }

  return details
}

async function handleBatchDetails(request, h, submitted) {
  const { workOrderSlug, workListId } = request.params
  const urls = getVaccinationReportUrls(request)
  let workOrder

  try {
    workOrder = await backendRequest(urls.workOrderPath)
  } catch (error) {
    if (error.statusCode !== statusCodes.notFound) {
      throw error
    }

    const message = request.t('pages.vaccinationDate.notFound')
    return h
      .view('error/index', {
        pageTitle: message,
        heading: statusCodes.notFound,
        message
      })
      .code(statusCodes.notFound)
  }

  const drafts = request.yar.get(sessionKey) ?? {}
  const values = formValues(
    submitted ? (request.payload ?? {}) : drafts[workOrderSlug]?.[workListId]
  )
  const validate = submitted && request.payload?.action !== 'save-for-later'
  const { batches, errorList, savedValues } = buildForm(
    request,
    values,
    validate
  )

  if (submitted && !errorList.length) {
    request.yar.set(sessionKey, {
      ...drafts,
      [workOrderSlug]: {
        ...drafts[workOrderSlug],
        [workListId]: savedValues
      }
    })

    if (!validate) {
      return h.redirect(urls.taskListUrl).code(303)
    }

    return h
      .redirect(
        urls.editingFromCheckAnswers
          ? urls.checkAnswersUrl
          : urls.allCattleVaccinatedUrl
      )
      .code(303)
  }

  const title = request.t(`${pageKey}.title`)
  const farmName =
    workOrder.cph?.locationName ||
    workOrder.cph?.cphCode ||
    workOrder.cphName ||
    workOrder.cphCode ||
    workOrder.id

  return h
    .view('report-vaccination/vaccine-batch-details', {
      title,
      pageTitle: errorList.length
        ? `${request.t('pages.vaccinationDate.errorPageTitlePrefix')}: ${title}`
        : title,
      farmName,
      backUrl: urls.editingFromCheckAnswers
        ? urls.checkAnswersUrl
        : urls.dateUrl,
      backText: request.t(
        urls.editingFromCheckAnswers
          ? 'pages.checkVaccinationAnswers.backToReview'
          : `${pageKey}.back`
      ),
      formUrl:
        urls.batchDetailsUrl +
        (urls.editingFromCheckAnswers ? urls.editQuery : ''),
      batches,
      errorList
    })
    .code(errorList.length ? statusCodes.badRequest : statusCodes.ok)
}

export const vaccineBatchDetailsController = {
  handler(request, h) {
    return handleBatchDetails(request, h, false)
  }
}

export const saveVaccineBatchDetailsController = {
  handler(request, h) {
    return handleBatchDetails(request, h, true)
  }
}
