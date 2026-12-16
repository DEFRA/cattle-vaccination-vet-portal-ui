function focusAnimal(box) {
  const row = box.closest('tr')
  const target = box.disabled ? row : box
  row.classList.add('app-cattle-row--found')
  target.focus()
  target.addEventListener(
    'blur',
    () => row.classList.remove('app-cattle-row--found'),
    { once: true }
  )
}

function initEarTagSearch(form) {
  const search = form.querySelector('#ear-tag-search')
  const list = form.querySelector('#matching-ear-tags')
  const status = form.querySelector('[data-search-status]')
  const tags = JSON.parse(form.querySelector('[data-ear-tags]').dataset.earTags)
  let active = -1

  function close() {
    active = -1
    list.hidden = true
    search.setAttribute('aria-expanded', 'false')
    search.removeAttribute('aria-activedescendant')
    status.textContent = ''
  }

  function showMatches() {
    close()
    list.replaceChildren()
    const query = search.value.trim()
    if (/^\d{1,4}$/.test(query)) {
      tags.forEach((tag, index) => {
        if (!tag.label.slice(-4).startsWith(query)) return
        const option = form.ownerDocument.createElement('li')
        option.id = 'match-animal-' + (index + 1)
        option.setAttribute('role', 'option')
        option.setAttribute('aria-selected', 'false')
        option.dataset.row = index + 1
        option.textContent = tag.label
        list.append(option)
      })
    }
    list.hidden = !list.children.length
    search.setAttribute('aria-expanded', String(!list.hidden))
    if (query && list.hidden) status.textContent = status.dataset.noMatches
  }

  function choose(option) {
    if (!option) return
    close()
    search.value = ''
    const row = option.dataset.row
    const box = form.querySelector('#animal-' + row)
    if (box) {
      if (!box.checked && !box.disabled) box.click()
      focusAnimal(box)
    } else {
      form.elements.pickKey.value = tags[Number(row) - 1].key
      form.elements.pick.value = row
      form.requestSubmit(form.elements.pick)
    }
  }

  search.addEventListener('input', showMatches)
  search.addEventListener('blur', close)
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (!list.hidden) choose(list.children[active])
    } else if (event.key === 'Escape') {
      close()
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      if (list.hidden) showMatches()
      if (list.hidden) return
      list.children[active]?.setAttribute('aria-selected', 'false')
      const last = list.children.length - 1
      active =
        event.key === 'ArrowDown'
          ? Math.min(active + 1, last)
          : active <= 0
            ? last
            : active - 1
      const option = list.children[active]
      option.setAttribute('aria-selected', 'true')
      search.setAttribute('aria-activedescendant', option.id)
      option.scrollIntoView({ block: 'nearest' })
    }
  })
  list.addEventListener('mousedown', (event) => event.preventDefault())
  list.addEventListener('click', (event) =>
    choose(event.target.closest('[role="option"]'))
  )
}

export function initCattleSelection(document, browser) {
  const form = document.querySelector('[data-select-cattle]')
  const selectPage = form?.querySelector('[data-select-page]')
  if (!selectPage) return
  const boxes = [...form.querySelectorAll('[name="cattle"]:not(:disabled)')]
  const count = form.querySelector('[data-selected-count]')
  const error = form.querySelector('[data-save-error]')
  const offPageCount =
    Number(count.textContent) - boxes.filter((box) => box.defaultChecked).length
  const changes = new Map()
  let pending

  async function flushChanges() {
    while (changes.size) {
      const batch = new Map(changes)
      const cattle = []
      const deselected = []
      for (const [key, checked] of batch) {
        if (checked) cattle.push(key)
        else deselected.push(key)
      }
      try {
        const response = await browser.fetch(form.getAttribute('action'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            action: 'autosave',
            crumb: form.elements.crumb.value,
            cattle,
            deselected
          }),
          keepalive: true
        })
        error.hidden = response.status === 204
      } catch {
        error.hidden = false
      }
      if (!error.hidden) return false
      for (const [key, checked] of batch) {
        if (changes.get(key) === checked) changes.delete(key)
      }
    }
    return true
  }

  function save() {
    pending ??= flushChanges().finally(() => {
      pending = undefined
    })
    return pending
  }

  function updateTally() {
    const checked = boxes.filter((box) => box.checked).length
    count.textContent = offPageCount + checked
    selectPage.checked = checked > 0 && checked === boxes.length
    selectPage.indeterminate = checked > 0 && checked < boxes.length
  }

  form.addEventListener('change', ({ target }) => {
    if (target !== selectPage && target.name !== 'cattle') return
    for (const box of target === selectPage ? boxes : [target]) {
      if (target === selectPage) box.checked = selectPage.checked
      changes.set(box.value, box.checked)
    }
    updateTally()
    save()
  })
  document.addEventListener('click', async (event) => {
    const link = event.target.closest?.('a[href]')
    if (
      !link ||
      !changes.size ||
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey ||
      link.target === '_blank'
    ) {
      return
    }
    event.preventDefault()
    if (await save()) browser.location.assign(link.href)
  })
  form.addEventListener('submit', async (event) => {
    if (!pending) return
    event.preventDefault()
    await pending
    form.requestSubmit(event.submitter)
  })
  browser.addEventListener('pageshow', (event) => {
    if (event.persisted && !changes.size) browser.location.reload()
  })

  initEarTagSearch(form)
  selectPage.disabled = !boxes.length
  updateTally()
  form.querySelector('[data-continue]').value = 'review'
  for (const control of form.querySelectorAll('[data-enhanced]')) {
    control.hidden = false
  }
  form.dataset.autosave = ''
  const target = document.getElementById(browser.location.hash.slice(1))
  const box = target?.closest('tr')?.querySelector('[name="cattle"]')
  if (box) focusAnimal(box)
}
