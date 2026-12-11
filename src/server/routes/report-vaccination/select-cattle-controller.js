import { parseISO } from 'date-fns'

import { statusCodes } from '#/server/common/constants/status-codes.js'
import { backendRequest } from '#/server/common/helpers/backend-client.js'
import {
  buildWorkListRows,
  buildWorkListSheets
} from '../work-orders/work-list.js'
import { getCompletedBatchDetails } from './vaccine-batch-details-controller.js'
import {
  getVaccinationReportDraft,
  updateVaccinationReportDraft
} from './vaccination-report-draft.js'
import { getVaccinationReportUrls } from './vaccination-report-urls.js'

function selectionPrerequisite(request, urls, draft) {
  if (draft.visitId) {
    return urls.confirmationUrl
  }
  if (!draft.vaccinationDate) {
    return urls.dateUrl
  }
  if (!getCompletedBatchDetails(request)) {
    return urls.batchDetailsUrl
  }
  if (draft.allCattleVaccinated !== 'no') {
    return urls.allCattleVaccinatedUrl
  }
}

function getPageNumber({ page }) {
  return page === undefined ? 1 : Number(/^page-([1-9]\d*)$/.exec(page)?.[1])
}

function pageNotFound(request, h) {
  const message = request.t('pages.vaccinationDate.notFound')
  return h
    .view('error/index', {
      pageTitle: message,
      heading: statusCodes.notFound,
      message
    })
    .code(statusCodes.notFound)
}

export const selectCattleController = {
  async handler(request, h) {
    const urls = getVaccinationReportUrls(request)
    const draft = getVaccinationReportDraft(request)
    const previousStep = selectionPrerequisite(request, urls, draft)
    if (previousStep) {
      return h.redirect(previousStep).code(303)
    }

    let workList
    try {
      workList = await backendRequest(urls.workListPath)
    } catch (error) {
      if (error.statusCode !== statusCodes.notFound) {
        throw error
      }
      return pageNotFound(request, h)
    }

    const rows = buildWorkListRows(
      workList.cattle,
      request.t,
      parseISO(draft.vaccinationDate)
    )
    const sheets = buildWorkListSheets(rows)
    const pageNumber = getPageNumber(request.params)
    const totalPages = Math.max(sheets.length, 1)
    if (!pageNumber || pageNumber > totalPages) {
      return pageNotFound(request, h)
    }

    const sheet = sheets[pageNumber - 1]
    const selected = new Set(draft.selectedCattle)
    for (const row of sheet?.rows ?? []) {
      row.checked = !row.isIneligible && selected.has(row.selectionKey)
    }
    // Keep the selectable rows for each printed sheet so a save only changes that sheet.
    updateVaccinationReportDraft(request, {
      selectableCattleByPage: sheets.map(({ rows }) =>
        rows
          .filter((row) => !row.isIneligible && row.selectionKey)
          .map((row) => row.selectionKey)
      ),
      selectionDate: draft.vaccinationDate
    })

    return h.view('report-vaccination/select-cattle', {
      pageTitle: request.t('pages.selectCattle.title'),
      farmName: workList.cphName || workList.cphCode || workList.name,
      sheet,
      pageNumber,
      totalPages,
      formUrl: urls.selectCattlePageUrl(pageNumber),
      backUrl:
        pageNumber === 1
          ? urls.allCattleVaccinatedUrl
          : urls.selectCattlePageUrl(pageNumber - 1)
    })
  }
}

export const saveCattleSelectionController = {
  options: { payload: { multipart: true } },
  handler(request, h) {
    const urls = getVaccinationReportUrls(request)
    const draft = getVaccinationReportDraft(request)
    const previousStep = selectionPrerequisite(request, urls, draft)
    if (previousStep) {
      return h.redirect(previousStep).code(303)
    }
    const pageNumber = getPageNumber(request.params)
    if (!pageNumber) {
      return pageNotFound(request, h)
    }
    const { selectableCattleByPage } = draft
    if (
      !selectableCattleByPage ||
      draft.selectionDate !== draft.vaccinationDate
    ) {
      return h.redirect(urls.selectCattlePageUrl(pageNumber)).code(303)
    }
    const totalPages = Math.max(selectableCattleByPage.length, 1)
    if (pageNumber > totalPages) {
      return pageNotFound(request, h)
    }

    const { cattle = [], action } = request.payload
    const checked = [].concat(cattle)
    const selectable = new Set(selectableCattleByPage[pageNumber - 1])
    if (
      !['continue', 'save-for-later'].includes(action) ||
      checked.some((key) => !selectable.has(key))
    ) {
      return h.response().code(statusCodes.badRequest)
    }

    const otherSelections = (draft.selectedCattle ?? []).filter(
      (key) => !selectable.has(key)
    )
    const finished = action === 'continue' && pageNumber === totalPages
    updateVaccinationReportDraft(request, {
      selectedCattle: [...new Set([...otherSelections, ...checked])],
      selectionComplete: finished
    })
    if (action === 'save-for-later') {
      return h.redirect(urls.taskListUrl).code(303)
    }
    return h
      .redirect(
        finished
          ? urls.checkAnswersUrl
          : urls.selectCattlePageUrl(pageNumber + 1)
      )
      .code(303)
  }
}
