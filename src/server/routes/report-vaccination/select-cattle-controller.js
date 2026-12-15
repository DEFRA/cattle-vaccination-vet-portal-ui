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

    const selected = new Set(draft.selectedCattle)
    const allSheets = request.query.view === 'all'
    for (const row of rows) {
      row.checked = !row.isIneligible && selected.has(row.selectionKey)
    }
    // Keep the selectable rows for each printed sheet so a save only changes that sheet.
    const selectableCattleByPage = sheets.map(({ rows }) =>
      rows
        .filter((row) => !row.isIneligible && row.selectionKey)
        .map((row) => row.selectionKey)
    )
    updateVaccinationReportDraft(request, {
      selectableCattleByPage,
      selectionDate: draft.vaccinationDate
    })

    return h.view('report-vaccination/select-cattle', {
      pageTitle: request.t('pages.selectCattle.title'),
      farmName: workList.cphName || workList.cphCode || workList.name,
      selectableCount: selectableCattleByPage.flat().length,
      sheets: allSheets ? sheets : sheets.slice(pageNumber - 1, pageNumber),
      firstPage: allSheets ? 1 : pageNumber,
      pageNumber,
      totalPages,
      formUrl:
        urls.selectCattlePageUrl(pageNumber) + (allSheets ? '?view=all' : ''),
      loadAllSheets: !allSheets && totalPages > 1,
      backUrl:
        pageNumber === 1
          ? urls.allCattleVaccinatedUrl
          : urls.selectCattlePageUrl(pageNumber - 1)
    })
  }
}

export const saveCattleSelectionController = {
  // The enhanced form submits the checked cattle from every sheet together.
  options: { payload: { multipart: true, maxParts: 20000 } },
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

    const { cattle = [], deselected = [], action } = request.payload
    const checked = [].concat(cattle)
    const unchecked = [].concat(deselected)
    const allSheets = request.query.view === 'all'
    const selectable = new Set(
      allSheets
        ? selectableCattleByPage.flat()
        : selectableCattleByPage[pageNumber - 1]
    )
    if (
      !['continue', 'save-for-later', 'autosave'].includes(action) ||
      [...checked, ...unchecked].some((key) => !selectable.has(key))
    ) {
      return h.response().code(statusCodes.badRequest)
    }

    if (action === 'autosave') {
      const selected = new Set(draft.selectedCattle)
      for (const key of checked) selected.add(key)
      for (const key of unchecked) selected.delete(key)
      updateVaccinationReportDraft(request, {
        selectedCattle: [...selected],
        selectionComplete: false
      })
      return h.response().code(statusCodes.noContent)
    }

    const otherSelections = allSheets
      ? []
      : (draft.selectedCattle ?? []).filter((key) => !selectable.has(key))
    const finished =
      action === 'continue' && (allSheets || pageNumber === totalPages)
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
