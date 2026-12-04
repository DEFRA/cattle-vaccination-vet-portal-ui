import { parseISO } from 'date-fns'

import { formatDate } from '#/config/nunjucks/filters/format-date.js'
import { statusCodes } from '#/server/common/constants/status-codes.js'
import { backendRequest } from '#/server/common/helpers/backend-client.js'
import {
  buildWorkListRows,
  buildWorkListSheets
} from '../work-orders/work-list.js'
import { getVaccinationReportDraft } from './vaccination-report-draft.js'
import { getVaccinationReportUrls } from './vaccination-report-urls.js'
import { getCompletedBatchDetails } from './vaccine-batch-details-controller.js'

const pageKey = 'pages.checkVaccinationAnswers'

export const checkAnswersController = {
  async handler(request, h) {
    const urls = getVaccinationReportUrls(request)
    let workList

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

    const { vaccinationDate, allCattleVaccinated } =
      getVaccinationReportDraft(request)
    if (!vaccinationDate) {
      return h.redirect(urls.dateUrl).code(303)
    }

    const batches = getCompletedBatchDetails(request)
    if (!batches) {
      return h.redirect(urls.batchDetailsUrl).code(303)
    }

    if (allCattleVaccinated !== 'yes') {
      return h.redirect(urls.allCattleVaccinatedUrl).code(303)
    }

    const date = parseISO(vaccinationDate)
    const cattle = buildWorkListRows(workList.cattle, request.t, date)
    const ineligibleCount = cattle.filter(
      (animal) => animal.isIneligible
    ).length
    const language = request.language?.split('-')[0]

    return h.view('report-vaccination/check-answers', {
      pageTitle: request.t(`${pageKey}.title`),
      farmName: workList.cphName || workList.cphCode || workList.name,
      urls,
      vaccinationDate: formatDate(date, 'd MMMM yyyy', language),
      vaccineBatchNumber: batches.vaccine.number,
      vaccineExpiry: formatDate(batches.vaccine.expiry, 'MMMM yyyy', language),
      diluentBatchNumber: batches.diluent.number,
      diluentExpiry: formatDate(batches.diluent.expiry, 'MMMM yyyy', language),
      vaccinatedCount: cattle.length - ineligibleCount,
      ineligibleCount,
      sheets: buildWorkListSheets(cattle)
    })
  }
}
