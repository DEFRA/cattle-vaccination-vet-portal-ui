const checkAnswersStep = 'check-answers'

export function getVaccinationReportUrls(request) {
  const { workOrderSlug, workListId } = request.params
  const workOrder = encodeURIComponent(workOrderSlug)
  const workList = encodeURIComponent(workListId)
  const taskListUrl = `/work-orders/${workOrder}`
  const reportUrl = `${taskListUrl}/work-lists/${workList}/report-vaccination`

  const selectCattleUrl = `${reportUrl}/select-vaccinated-cattle`

  return {
    taskListUrl,
    workOrderPath: `/workorders/${workOrder}`,
    workListPath: `/workorders/${workOrder}/work-lists/${workList}`,
    dateUrl: `${reportUrl}/date`,
    batchDetailsUrl: `${reportUrl}/vaccine-batch-details`,
    allCattleVaccinatedUrl: `${reportUrl}/all-cattle-vaccinated`,
    selectCattleUrl,
    selectCattlePageUrl(pageNumber) {
      return pageNumber > 1
        ? `${selectCattleUrl}/page-${pageNumber}`
        : selectCattleUrl
    },
    checkAnswersUrl: `${reportUrl}/${checkAnswersStep}`,
    confirmationUrl: `${reportUrl}/confirmation`,
    editQuery: `?from=${checkAnswersStep}`,
    editingFromCheckAnswers: request.query.from === checkAnswersStep
  }
}
