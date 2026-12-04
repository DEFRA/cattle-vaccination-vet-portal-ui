import { formatDate } from '#/config/nunjucks/filters/format-date.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { backendRequest } from '#/server/common/helpers/backend-client.js'
import {
  getVaccinationReportDraft,
  updateVaccinationReportDraft
} from './vaccination-report-draft.js'

const pageKey = 'pages.allCattleVaccinated'
const fieldName = 'all-cattle-vaccinated'

async function handleAllCattleVaccinated(request, h, submitted) {
  const { workOrderSlug, workListId } = request.params
  const encodedWorkOrderSlug = encodeURIComponent(workOrderSlug)
  const workListPath = `/work-lists/${encodeURIComponent(workListId)}`
  const taskListUrl = `/work-orders/${encodedWorkOrderSlug}`
  const reportUrl = `${taskListUrl}${workListPath}/report-vaccination`
  const draft = getVaccinationReportDraft(request)
  let workList

  try {
    workList = await backendRequest(
      `/workorders/${encodedWorkOrderSlug}${workListPath}`
    )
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

  if (!draft.vaccinationDate) {
    return h.redirect(`${reportUrl}/date`).code(303)
  }

  const answer = submitted
    ? request.payload?.[fieldName]
    : draft.allCattleVaccinated
  const saveForLater = request.payload?.action === 'save-for-later'
  const validAnswer = answer === 'yes' || answer === 'no'
  const errorMessage =
    submitted && !validAnswer && !(saveForLater && answer === undefined)
      ? request.t(`${pageKey}.required`)
      : undefined

  if (submitted && !errorMessage) {
    if (validAnswer) {
      updateVaccinationReportDraft(request, { allCattleVaccinated: answer })
    }

    // Return to the task list until the selection and review steps are available.
    return h.redirect(taskListUrl).code(303)
  }

  const language = request.language?.split('-')[0]
  const question = request.t(`${pageKey}.question`, {
    date: formatDate(draft.vaccinationDate, 'd MMMM yyyy', language)
  })

  return h
    .view('report-vaccination/all-cattle-vaccinated', {
      pageTitle: errorMessage
        ? `${request.t('pages.vaccinationDate.errorPageTitlePrefix')}: ${question}`
        : question,
      question,
      farmName: workList.cphName || workList.cphCode || workList.name,
      batchDetailsUrl: `${reportUrl}/vaccine-batch-details`,
      formUrl: `${reportUrl}/${fieldName}`,
      fieldName,
      answer: validAnswer ? answer : undefined,
      errorMessage
    })
    .code(errorMessage ? statusCodes.badRequest : statusCodes.ok)
}

export const allCattleVaccinatedController = {
  handler(request, h) {
    return handleAllCattleVaccinated(request, h, false)
  }
}

export const saveAllCattleVaccinatedController = {
  handler(request, h) {
    return handleAllCattleVaccinated(request, h, true)
  }
}
