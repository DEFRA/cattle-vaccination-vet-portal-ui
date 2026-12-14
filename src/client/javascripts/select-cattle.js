function initPagination(form, pages, browser) {
  const navigations = form.querySelectorAll('.govuk-pagination')
  const heading = (page) => page.querySelector('h2')

  function updateNavigation(nav, current) {
    const links = nav.querySelectorAll('li a')
    nav
      .querySelectorAll('.govuk-pagination__item--ellipsis')
      .forEach((item) => item.remove())
    let gap = false
    for (const [index, link] of links.entries()) {
      const item = link.parentElement
      item.hidden =
        index !== 0 &&
        index !== pages.length - 1 &&
        Math.abs(index - current) > 1
      item.classList.toggle(
        'govuk-pagination__item--current',
        index === current
      )
      if (index === current) {
        link.setAttribute('aria-current', 'page')
      } else {
        link.removeAttribute('aria-current')
      }
      if (item.hidden && !gap) {
        const ellipsis = form.ownerDocument.createElement('li')
        ellipsis.className =
          'govuk-pagination__item govuk-pagination__item--ellipsis'
        ellipsis.setAttribute('aria-hidden', 'true')
        ellipsis.textContent = '⋯'
        item.before(ellipsis)
      }
      gap = item.hidden
    }
    for (const [rel, index] of [
      ['prev', current - 1],
      ['next', current + 1]
    ]) {
      const link = nav.querySelector(`[rel="${rel}"]`)
      link.parentElement.hidden = !pages[index]
      if (pages[index]) {
        link.hash = heading(pages[index]).id
      }
    }
  }

  function displayPage(page) {
    for (const section of pages) {
      section.hidden = section !== page
    }
    const current = pages.indexOf(page)
    for (const nav of navigations) {
      updateNavigation(nav, current)
    }
  }

  function pageFromHash() {
    return (
      pages.find((page) => '#' + heading(page).id === browser.location.hash) ??
      pages[Number(form.dataset.initialPage) - 1] ??
      pages[0]
    )
  }

  function openPage(page) {
    const hash = '#' + heading(page).id
    if (browser.location.hash !== hash) {
      browser.history.pushState(null, '', hash)
    }
    displayPage(page)
  }

  form.addEventListener('click', (event) => {
    const link = event.target.closest('.govuk-pagination a')
    if (
      !link ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return
    }
    event.preventDefault()
    const page = pages.find(
      (section) => '#' + heading(section).id === link.hash
    )
    openPage(page)
    heading(page).focus()
  })
  browser.addEventListener('hashchange', () => {
    const page = pageFromHash()
    displayPage(page)
    heading(page).focus()
  })
  displayPage(pageFromHash())
  return openPage
}

function initEarTagSearch(form, boxes, openPage) {
  const input = form.querySelector('#ear-tag-search')
  const list = form.querySelector('#matching-ear-tags')
  const status = form.querySelector('[data-search-status]')
  let matches = []
  let activeIndex = -1

  function close() {
    list.hidden = true
    input.setAttribute('aria-expanded', 'false')
    input.removeAttribute('aria-activedescendant')
    status.textContent = ''
    activeIndex = -1
  }

  function search() {
    close()
    const query = input.value.trim()
    matches =
      query && /^\d{1,4}$/.test(query)
        ? boxes.filter((box) => box.dataset.lastFour.startsWith(query))
        : []
    const options = matches.map((box, index) => {
      const option = form.ownerDocument.createElement('li')
      option.id = 'match-' + box.id
      option.setAttribute('role', 'option')
      option.setAttribute('aria-selected', 'false')
      option.dataset.index = index
      option.textContent = box.labels[0].textContent.trim()
      return option
    })
    list.replaceChildren(...options)
    if (matches.length) {
      list.hidden = false
      input.setAttribute('aria-expanded', 'true')
    } else if (query) {
      status.textContent = status.dataset.noMatches
    }
  }

  function choose(index) {
    const box = matches[index]
    close()
    input.value = ''
    openPage(box.closest('[data-cattle-page]'))
    if (!box.checked && !box.disabled) {
      box.click()
    }
    const row = box.closest('tr')
    row.classList.add('app-cattle-row--found')
    const target = box.disabled ? row : box
    if (box.disabled) {
      row.tabIndex = -1
    }
    target.focus()
    target.addEventListener(
      'blur',
      () => row.classList.remove('app-cattle-row--found'),
      { once: true }
    )
  }

  input.addEventListener('input', search)
  input.addEventListener('blur', close)
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      if (!list.hidden && activeIndex !== -1) {
        choose(activeIndex)
      }
    } else if (event.key === 'Escape') {
      close()
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      if (list.hidden) {
        search()
      }
      if (!matches.length) {
        return
      }
      const previous = list.children[activeIndex]
      previous?.setAttribute('aria-selected', 'false')
      activeIndex =
        event.key === 'ArrowDown'
          ? Math.min(activeIndex + 1, matches.length - 1)
          : activeIndex <= 0
            ? matches.length - 1
            : activeIndex - 1
      const option = list.children[activeIndex]
      option.setAttribute('aria-selected', 'true')
      input.setAttribute('aria-activedescendant', option.id)
      option.scrollIntoView({ block: 'nearest' })
    }
  })
  list.addEventListener('mousedown', (event) => event.preventDefault())
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[role="option"]')
    if (option) {
      choose(Number(option.dataset.index))
    }
  })
}

function initAutosave(form, browser) {
  const error = form.querySelector('[data-save-error]')
  const changes = new Map()
  let pending
  let dirty = false

  async function saveChanges() {
    do {
      dirty = false
      const batch = new Map(changes)
      const cattle = []
      const deselected = []
      for (const [key, checked] of batch) {
        if (checked) {
          cattle.push(key)
        } else {
          deselected.push(key)
        }
      }
      const body = JSON.stringify({
        action: 'autosave',
        crumb: form.elements.crumb.value,
        cattle,
        deselected
      })
      try {
        const response = await browser.fetch(form.getAttribute('action'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body,
          keepalive: new Blob([body]).size < 65536
        })
        error.hidden = response.status === 204
        if (error.hidden) {
          for (const [key, checked] of batch) {
            if (changes.get(key) === checked) {
              changes.delete(key)
            }
          }
        }
      } catch {
        error.hidden = false
      }
    } while (dirty && changes.size)
    pending = undefined
  }

  form.addEventListener('submit', async (event) => {
    if (pending) {
      event.preventDefault()
      const button = event.submitter
      await pending
      form.requestSubmit(button)
    }
  })

  return (boxes) => {
    for (const box of boxes) {
      changes.set(box.value, box.checked)
    }
    dirty = true
    pending ??= saveChanges()
  }
}

export async function initCattleSelection(document, browser) {
  let form = document.querySelector('[data-select-cattle]')
  if (form?.dataset.allSheetsUrl) {
    // The native sheet stays usable while the enhanced checklist is loading.
    let inUse = false
    const keepNativeForm = () => {
      inUse = true
    }
    form.addEventListener('focusin', keepNativeForm)
    form.addEventListener('change', keepNativeForm)
    form.addEventListener('submit', keepNativeForm)
    let fullForm
    try {
      const response = await browser.fetch(form.dataset.allSheetsUrl)
      if (!response.ok || response.redirected) return
      const html = new browser.DOMParser().parseFromString(
        await response.text(),
        'text/html'
      )
      fullForm = html.querySelector('form[data-select-cattle]')
    } catch {
      return
    } finally {
      form.removeEventListener('focusin', keepNativeForm)
      form.removeEventListener('change', keepNativeForm)
      form.removeEventListener('submit', keepNativeForm)
    }
    if (
      inUse ||
      form.contains(document.activeElement) ||
      !fullForm ||
      fullForm.hasAttribute('data-all-sheets-url')
    ) {
      return
    }
    const enhanced = document.importNode(fullForm, true)
    form.replaceWith(enhanced)
    form = enhanced
  }
  const pages = [...(form?.querySelectorAll('[data-cattle-page]') ?? [])]
  if (!pages.length) {
    return
  }

  const boxes = [...form.querySelectorAll('[name="cattle"]')]
  const openPage = initPagination(form, pages, browser)
  const save = initAutosave(form, browser)
  const count = form.querySelector('[data-selected-count]')

  function updateCount() {
    count.textContent = boxes.filter(
      (box) => box.checked && !box.disabled
    ).length
  }
  updateCount()

  for (const page of pages) {
    const selectPage = page.querySelector('[data-select-page]')
    const eligible = [
      ...page.querySelectorAll('[name="cattle"]:not(:disabled)')
    ]
    selectPage.disabled = !eligible.length

    function updatePage() {
      const checked = eligible.filter((box) => box.checked).length
      selectPage.checked = checked > 0 && checked === eligible.length
      selectPage.indeterminate = checked > 0 && checked < eligible.length
    }

    updatePage()
    page.addEventListener('change', (event) => {
      if (event.target === selectPage) {
        for (const box of eligible) {
          box.checked = selectPage.checked
        }
      }
      updatePage()
      updateCount()
      save(event.target === selectPage ? eligible : [event.target])
    })
  }

  initEarTagSearch(form, boxes, openPage)
  for (const control of form.querySelectorAll('[data-enhanced]')) {
    control.hidden = false
  }
}
