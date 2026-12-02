const sessionKey = 'vaccinationReportDrafts'

export function getVaccinationReportDraft(request) {
  const { workOrderSlug, workListId } = request.params
  const drafts = request.yar.get(sessionKey)

  return drafts?.[workOrderSlug]?.[workListId] ?? {}
}

export function updateVaccinationReportDraft(request, changes) {
  const { workOrderSlug, workListId } = request.params
  const drafts = request.yar.get(sessionKey) ?? {}
  const workOrderDrafts = drafts[workOrderSlug]

  request.yar.set(sessionKey, {
    ...drafts,
    [workOrderSlug]: {
      ...workOrderDrafts,
      [workListId]: { ...workOrderDrafts?.[workListId], ...changes }
    }
  })
}
