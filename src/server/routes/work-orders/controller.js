import { statusCodes } from '#/server/common/constants/status-codes.js'
import { backendRequest } from '#/server/common/helpers/backend-client.js'
import {
  buildWorkListRows,
  buildWorkListSheets,
  continuedWorkListPageSize
} from './work-list.js'

function newestWorkListFirst(left, right) {
  return Date.parse(right.createdDate || 0) - Date.parse(left.createdDate || 0)
}

/**
 * Work orders page controller.
 */
export const workOrdersController = {
  async handler(request, h) {
    const workOrders = await backendRequest('/workorders')

    return h.view('work-orders/index', {
      pageTitle: request.t('pages.workOrders.title'),
      heading: request.t('pages.workOrders.heading'),
      workOrders,
      breadcrumbs: [
        {
          text: request.t('navigation.home'),
          href: '/'
        },
        {
          text: request.t('navigation.workOrders')
        }
      ]
    })
  }
}

function workOrderNotFound(h) {
  return h
    .view('error/index', {
      pageTitle: 'Page not found',
      heading: statusCodes.notFound,
      message: 'Page not found'
    })
    .code(statusCodes.notFound)
}

/**
 * Work order task list page controller.
 */
export const workOrderController = {
  async handler(request, h) {
    const { workOrderSlug } = request.params
    let workOrder

    try {
      workOrder = await backendRequest(
        `/workorders/${encodeURIComponent(workOrderSlug)}`
      )
    } catch (error) {
      if (error.statusCode !== statusCodes.notFound) {
        throw error
      }

      return workOrderNotFound(h)
    }

    const cph = workOrder.cph
    const name = cph?.locationName || cph?.cphCode || workOrder.id

    return h.view('work-orders/details', {
      pageTitle: request.t('pages.workOrder.title', { name }),
      name,
      issueDate: cph?.startDate,
      workOrderSlug,
      cphCode: cph?.cphCode,
      address: cph?.address,
      workLists: (workOrder.workLists || []).toSorted(newestWorkListFirst)
    })
  }
}

/**
 * Creates a work list, then opens that work list.
 */
export const createWorkListController = {
  async handler(request, h) {
    const { workOrderSlug } = request.params
    let workList

    try {
      workList = await backendRequest(
        `/workorders/${encodeURIComponent(workOrderSlug)}/work-lists`,
        { method: 'POST' }
      )
    } catch (error) {
      if (error.statusCode !== statusCodes.notFound) {
        throw error
      }

      return workOrderNotFound(h)
    }

    const headingId = `worklist-${encodeURIComponent(workList.id)}`

    return h
      .redirect(
        `/work-orders/${encodeURIComponent(workOrderSlug)}#${encodeURIComponent(headingId)}`
      )
      .code(303)
  }
}

/**
 * Cattle on a work list.
 */
export const workListController = {
  async handler(request, h) {
    const { workOrderSlug, workListId } = request.params
    let workList

    try {
      workList = await backendRequest(
        `/workorders/${encodeURIComponent(workOrderSlug)}/work-lists/${encodeURIComponent(workListId)}`
      )
    } catch (error) {
      if (error.statusCode !== statusCodes.notFound) {
        throw error
      }

      return workOrderNotFound(h)
    }

    const rows = buildWorkListRows(workList.cattle, request.t)
    const sheets = buildWorkListSheets(rows)
    const farmName = workList.cphName || workList.cphCode || workList.name
    const farmAndCph =
      workList.cphCode && workList.cphCode !== farmName
        ? `${farmName} - ${request.t('pages.workList.cph')}: ${workList.cphCode}`
        : farmName

    return h.view('work-orders/work-list', {
      pageTitle: request.t('pages.workList.title', {
        name: farmName,
        interpolation: { escapeValue: false }
      }),
      farmName,
      farmAndCph,
      createdDate: workList.createdDate,
      cattleCount: rows.length,
      sheets,
      blankPageRowCount: continuedWorkListPageSize,
      totalPages: sheets.length + 1
    })
  }
}
