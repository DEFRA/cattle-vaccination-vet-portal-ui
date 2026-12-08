const checkAnswersStep = 'check-answers'

export function getVaccinationReportUrls(request) {
  const { workOrderSlug, workListId } = request.params
  const workOrder = encodeURIComponent(workOrderSlug)
  const workList = encodeURIComponent(workListId)
  const taskListUrl = `/work-orders/${workOrder}`
  const reportUrl = `${taskListUrl}/work-lists/${workList}/report-vaccination`

  return {
    taskListUrl,
    workOrderPath: `/workorders/${workOrder}`,
    workListPath: `/workorders/${workOrder}/work-lists/${workList}`,
    dateUrl: `${reportUrl}/date`,
    batchDetailsUrl: `${reportUrl}/vaccine-batch-details`,
    allCattleVaccinatedUrl: `${reportUrl}/all-cattle-vaccinated`,
    checkAnswersUrl: `${reportUrl}/${checkAnswersStep}`,
    confirmationUrl: `${reportUrl}/confirmation`,
    editQuery: `?from=${checkAnswersStep}`,
    editingFromCheckAnswers: request.query.from === checkAnswersStep
  }
}
