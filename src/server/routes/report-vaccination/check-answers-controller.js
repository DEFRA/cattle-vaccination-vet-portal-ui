import { createHash } from 'node:crypto'
import { parseISO } from 'date-fns'

import { formatDate } from '#/config/nunjucks/filters/format-date.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { backendRequest } from '#/server/common/helpers/backend-client.js'
import {
  buildWorkListRows,
  buildWorkListSheets
} from '../work-orders/work-list.js'
import {
  getVaccinationReportDraft,
  updateVaccinationReportDraft
} from './vaccination-report-draft.js'
import { getVaccinationReportUrls } from './vaccination-report-urls.js'
import { getCompletedBatchDetails } from './vaccine-batch-details-controller.js'

const pageKey = 'pages.checkVaccinationAnswers'

async function checkAnswers(request, h, submit) {
  const urls = getVaccinationReportUrls(request)
  const draft = getVaccinationReportDraft(request)
  if (draft.visitId) {
    return h.redirect(urls.confirmationUrl).code(303)
  }
  if (!draft.vaccinationDate) {
    return h.redirect(urls.dateUrl).code(303)
  }

  const batches = getCompletedBatchDetails(request)
  if (!batches) {
    return h.redirect(urls.batchDetailsUrl).code(303)
  }
  const partialReport = draft.allCattleVaccinated === 'no'
  if (partialReport && !draft.selectionComplete) {
    return h.redirect(urls.selectCattleUrl).code(303)
  }
  if (!partialReport && draft.allCattleVaccinated !== 'yes') {
    return h.redirect(urls.allCattleVaccinatedUrl).code(303)
  }

  let workList = draft.reviewWorkList
  if (!submit) {
    try {
      workList = await backendRequest(urls.workListPath)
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
    // Keep exactly the cattle reviewed, including when the backend is down on submit.
    updateVaccinationReportDraft(request, { reviewWorkList: workList })
  }
  if (!workList) {
    return h.redirect(urls.checkAnswersUrl).code(303)
  }

  const date = parseISO(draft.vaccinationDate)
  const selected = new Set(draft.selectedCattle)
  const cattle = buildWorkListRows(workList.cattle, request.t, date).map(
    (animal) => ({
      ...animal,
      vaccinated:
        !animal.isIneligible &&
        (!partialReport || selected.has(animal.selectionKey))
    })
  )
  const vaccinated = cattle.filter((animal) => animal.vaccinated)
  const animalIds = vaccinated.map((animal) => animal.id)
  const report = {
    vaccinationDate: draft.vaccinationDate,
    ...batches,
    animalIds
  }
  const reviewKey = createHash('sha256')
    .update(JSON.stringify(report))
    .digest('hex')
  let errorMessage
  let statusCode = statusCodes.ok
  if (submit && request.payload?.reviewKey !== reviewKey) {
    errorMessage = request.t(`${pageKey}.reviewChanged`)
    statusCode = statusCodes.conflict
  } else if (submit) {
    try {
      if (animalIds.some((id) => !id)) {
        throw new Error('Missing animal ID on the reviewed work list')
      }
      const receipt = await backendRequest(
        `${urls.workListPath}/vaccination-reports`,
        {
          method: 'POST',
          body: report
        }
      )
      if (!receipt?.id) {
        throw new Error('Missing vaccination visit receipt')
      }
      updateVaccinationReportDraft(request, {
        visitId: receipt.id,
        reviewWorkList: null
      })
      return h.redirect(urls.confirmationUrl).code(303)
    } catch (error) {
      request.logger.error(error, 'Vaccination report submission failed')
      errorMessage = request.t(`${pageKey}.submitError`)
      statusCode =
        error.statusCode === statusCodes.conflict
          ? statusCodes.conflict
          : statusCodes.serviceUnavailable
    }
  }

  const language = request.language?.split('-')[0]
  const title = request.t(`${pageKey}.title`)
  return h
    .view('report-vaccination/check-answers', {
      pageTitle: errorMessage
        ? `${request.t('pages.vaccinationDate.errorPageTitlePrefix')}: ${title}`
        : title,
      title,
      errorMessage,
      reviewKey,
      farmName: workList.cphName || workList.cphCode || workList.name,
      urls,
      vaccinationDate: formatDate(date, 'd MMMM yyyy', language),
      vaccineBatchNumber: batches.vaccine.number,
      vaccineExpiry: formatDate(batches.vaccine.expiry, 'MMMM yyyy', language),
      diluentBatchNumber: batches.diluent?.number,
      diluentExpiry:
        batches.diluent &&
        formatDate(batches.diluent.expiry, 'MMMM yyyy', language),
      vaccinatedCount: animalIds.length,
      partialReport,
      ineligibleCount: cattle.filter((animal) => animal.isIneligible).length,
      sheets: buildWorkListSheets(cattle)
    })
    .code(statusCode)
}

export const checkAnswersController = {
  handler: (request, h) => checkAnswers(request, h, false)
}

export const submitReportController = {
  handler: (request, h) => checkAnswers(request, h, true)
}

export const confirmationController = {
  handler(request, h) {
    if (!getVaccinationReportDraft(request).visitId) {
      return h
        .redirect(getVaccinationReportUrls(request).checkAnswersUrl)
        .code(303)
    }
    return h.view('report-vaccination/confirmation', {
      pageTitle: request.t('pages.vaccinationConfirmation.title')
    })
  }
}
