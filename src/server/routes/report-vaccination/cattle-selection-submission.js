function pickedAnimal({ pick, pickKey }, sheets, urls) {
  if (typeof pick !== 'string') return null
  const rowNumber = Number(pick)
  if (!Number.isSafeInteger(rowNumber) || rowNumber < 1) return null

  let index = rowNumber - 1
  for (const [page, keys] of sheets.entries()) {
    if (index < keys.length) {
      const key = keys[index]
      if ((key ?? '') !== pickKey) return null
      const anchor = (key ? '#animal-' : '#row-') + rowNumber
      return { key, nextUrl: urls.selectCattlePageUrl(page + 1) + anchor }
    }
    index -= keys.length
  }
  return null
}

function nextSelectionStep(payload, { draft, pageNumber, allSheets, urls }) {
  switch (payload.action) {
    case 'autosave':
      return { nextUrl: null }
    case 'save-for-later':
      return { nextUrl: urls.taskListUrl }
    case 'continue':
      if (!allSheets && pageNumber < draft.selectableCattleByPage.length) {
        return { nextUrl: urls.selectCattlePageUrl(pageNumber + 1) }
      }
      return { nextUrl: urls.checkAnswersUrl, complete: true }
    case 'review':
      return { nextUrl: urls.checkAnswersUrl, complete: true }
    case undefined:
      return pickedAnimal(payload, draft.selectableCattleByPage, urls)
    default:
      return null
  }
}

export function readCattleSelection(payload, context) {
  const { draft, pageNumber, allSheets } = context
  const step = nextSelectionStep(payload, context)
  if (!step) return null

  const sheets = draft.selectableCattleByPage
  const pageKeys = allSheets ? sheets.flat() : (sheets[pageNumber - 1] ?? [])
  const selectable = new Set(pageKeys.filter(Boolean))
  const { cattle = [], deselected = [] } = payload
  const checked = new Set([].concat(cattle))
  const unchecked = new Set([].concat(deselected))
  if (!checked.isSubsetOf(selectable) || !unchecked.isSubsetOf(selectable)) {
    return null
  }

  const previous = new Set(draft.selectedCattle)
  let selected
  if (payload.action === 'autosave') {
    // Autosave sends only changed ticks. A submitted form replaces its sheet.
    selected = previous.union(checked).difference(unchecked)
  } else {
    const otherSheets = allSheets ? new Set() : previous.difference(selectable)
    selected = otherSheets.union(checked)
    if (step.key) selected.add(step.key)
  }
  return {
    changes: {
      selectedCattle: [...selected],
      selectionComplete: step.complete ?? false
    },
    nextUrl: step.nextUrl
  }
}
