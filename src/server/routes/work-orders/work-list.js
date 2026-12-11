import {
  addMonths,
  endOfDay,
  isAfter,
  isWithinInterval,
  parseISO,
  startOfDay,
  subMonths
} from 'date-fns'
import { formatDate } from '#/config/nunjucks/filters/format-date.js'

const firstWorkListPageSize = 30
export const continuedWorkListPageSize = 35
const vaccinationEligibilityPeriodMonths = 8
const vaccinationNoteLookbackMonths = 12

function splitEarTag(earTag) {
  const value = (earTag || '').replaceAll(/\s/g, '')
  const lastFour = value.slice(-4)

  if (/^UK\d{12}$/.test(value)) {
    return {
      prefix: `UK ${value.slice(2, 8)} ${value.slice(8, -4)}`,
      lastFour
    }
  }

  return {
    prefix: value.slice(0, -4),
    lastFour
  }
}

function getVaccinationStatus(vaccinationDate, asAt, t) {
  if (!vaccinationDate) {
    return { vaccinationNote: '', isIneligible: false }
  }

  const parsedVaccinationDate = parseISO(vaccinationDate)
  const vaccinationPeriod = {
    start: startOfDay(subMonths(asAt, vaccinationNoteLookbackMonths)),
    end: endOfDay(asAt)
  }

  if (!isWithinInterval(parsedVaccinationDate, vaccinationPeriod)) {
    return { vaccinationNote: '', isIneligible: false }
  }

  const earliestVaccinationDate = addMonths(
    parsedVaccinationDate,
    vaccinationEligibilityPeriodMonths
  )

  if (isAfter(earliestVaccinationDate, endOfDay(asAt))) {
    return {
      vaccinationNote: t('pages.workList.notEligible', {
        date: formatDate(earliestVaccinationDate, 'dd/MM/yyyy'),
        interpolation: { escapeValue: false }
      }),
      isIneligible: true
    }
  }

  return {
    vaccinationNote: t('pages.workList.lastVaccinationDate', {
      date: formatDate(parsedVaccinationDate, 'dd/MM/yyyy'),
      interpolation: { escapeValue: false }
    }),
    isIneligible: false
  }
}

export function buildWorkListRows(cattle, t, asAt = new Date()) {
  const rows = cattle.map((animal) => {
    const vaccinationDate = animal.lastVaccination?.cattleBCG
    const vaccinationStatus = getVaccinationStatus(vaccinationDate, asAt, t)

    return {
      ...animal,
      selectionKey: animal.id || animal.earTag,
      dob: animal.dob ? formatDate(animal.dob, 'dd/MM/yyyy') : '',
      ...vaccinationStatus,
      earTagParts: splitEarTag(animal.earTag)
    }
  })
  const lastFourCounts = rows.reduce((counts, row) => {
    const lastFour = row.earTagParts.lastFour

    if (lastFour) {
      counts[lastFour] = (counts[lastFour] || 0) + 1
    }

    return counts
  }, {})

  rows.sort(
    (left, right) =>
      left.earTagParts.lastFour.localeCompare(right.earTagParts.lastFour) ||
      left.earTagParts.prefix.localeCompare(right.earTagParts.prefix)
  )

  return rows.map((row, index) => ({
    ...row,
    number: index + 1,
    hasDuplicateLastFour: lastFourCounts[row.earTagParts.lastFour] > 1
  }))
}

export function buildWorkListSheets(rows) {
  const sheets = []

  for (let start = 0; start < rows.length;) {
    const pageSize =
      start === 0 ? firstWorkListPageSize : continuedWorkListPageSize
    const pageRows = rows.slice(start, start + pageSize)

    sheets.push({
      rows: pageRows,
      range: `${pageRows[0].earTagParts.lastFour}–${pageRows.at(-1).earTagParts.lastFour}`
    })
    start += pageSize
  }

  return sheets
}
