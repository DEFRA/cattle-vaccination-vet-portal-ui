import { isDeepStrictEqual } from 'node:util'
import { parseISO } from 'date-fns'

import { statusCodes } from '#/server/common/constants/status-codes.js'
import { backendRequest } from '#/server/common/helpers/backend-client.js'
import {
  buildWorkListRows,
  buildWorkListSheets
} from '../work-orders/work-list.js'
import { readCattleSelection } from './cattle-selection-submission.js'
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

function buildPagination(page, totalPages, pageUrl, t) {
  if (totalPages < 2) return null

  const items = []
  const visible = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter((number) => number >= 1 && number <= totalPages)
    .sort((left, right) => left - right)
  for (const [index, number] of visible.entries()) {
    if (number - visible[index - 1] > 1) items.push({ ellipsis: true })
    items.push({
      number,
      href: pageUrl(number),
      current: number === page,
      visuallyHiddenText: t('pages.selectCattle.page', { page: number })
    })
  }
  return {
    landmarkLabel: t('pages.selectCattle.pages'),
    items,
    previous: page > 1 && {
      href: pageUrl(page - 1),
      text: t('pages.selectCattle.previous')
    },
    next: page < totalPages && {
      href: pageUrl(page + 1),
      text: t('pages.selectCattle.next')
    }
  }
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
    for (const row of rows) {
      row.checked = !row.isIneligible && selected.has(row.selectionKey)
    }
    // Keep row positions for ear-tag search, including rows that cannot be selected.
    const selectableCattleByPage = sheets.map(({ rows }) =>
      rows.map((row) => (!row.isIneligible && row.selectionKey) || null)
    )
    if (
      draft.selectionDate !== draft.vaccinationDate ||
      !isDeepStrictEqual(draft.selectableCattleByPage, selectableCattleByPage)
    ) {
      updateVaccinationReportDraft(request, {
        selectableCattleByPage,
        selectionDate: draft.vaccinationDate
      })
    }

    return h.view('report-vaccination/select-cattle', {
      pageTitle: request.t('pages.selectCattle.title'),
      farmName: workList.cphName || workList.cphCode || workList.name,
      selectableCount: selectableCattleByPage.flat().filter(Boolean).length,
      selectedCount: rows.filter((row) => row.checked).length,
      earTags: rows.map((row) => ({
        label: row.earTagParts.prefix + row.earTagParts.lastFour,
        key: (!row.isIneligible && row.selectionKey) || ''
      })),
      sheet: sheets[pageNumber - 1],
      pagination: buildPagination(
        pageNumber,
        totalPages,
        urls.selectCattlePageUrl,
        request.t
      ),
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
  // Older open forms can still submit all sheets together.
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

    const submission = readCattleSelection(request.payload, {
      draft,
      pageNumber,
      allSheets: request.query.view === 'all',
      urls
    })
    if (!submission) return h.response().code(statusCodes.badRequest)

    updateVaccinationReportDraft(request, submission.changes)
    return submission.nextUrl
      ? h.redirect(submission.nextUrl).code(303)
      : h.response().code(statusCodes.noContent)
  }
}
