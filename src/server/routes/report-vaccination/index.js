import {
  vaccinationDateController,
  saveVaccinationDateController
} from './vaccination-date-controller.js'
import {
  vaccineBatchDetailsController,
  saveVaccineBatchDetailsController
} from './vaccine-batch-details-controller.js'
import {
  allCattleVaccinatedController,
  saveAllCattleVaccinatedController
} from './all-cattle-vaccinated-controller.js'
import {
  selectCattleController,
  saveCattleSelectionController
} from './select-cattle-controller.js'
import {
  checkAnswersController,
  submitReportController,
  confirmationController
} from './check-answers-controller.js'

const reportPath =
  '/work-orders/{workOrderSlug}/work-lists/{workListId}/report-vaccination'

export const reportVaccination = {
  plugin: {
    name: 'report-vaccination',
    register(server) {
      server.route([
        {
          method: 'GET',
          path: `${reportPath}/date`,
          ...vaccinationDateController
        },
        {
          method: 'POST',
          path: `${reportPath}/date`,
          ...saveVaccinationDateController
        },
        {
          method: 'GET',
          path: `${reportPath}/vaccine-batch-details`,
          ...vaccineBatchDetailsController
        },
        {
          method: 'POST',
          path: `${reportPath}/vaccine-batch-details`,
          ...saveVaccineBatchDetailsController
        },
        {
          method: 'GET',
          path: `${reportPath}/all-cattle-vaccinated`,
          ...allCattleVaccinatedController
        },
        {
          method: 'POST',
          path: `${reportPath}/all-cattle-vaccinated`,
          ...saveAllCattleVaccinatedController
        },
        {
          method: 'GET',
          path: `${reportPath}/select-vaccinated-cattle/{page?}`,
          ...selectCattleController
        },
        {
          method: 'POST',
          path: `${reportPath}/select-vaccinated-cattle/{page?}`,
          ...saveCattleSelectionController
        },
        {
          method: 'GET',
          path: `${reportPath}/check-answers`,
          ...checkAnswersController
        },
        {
          method: 'POST',
          path: `${reportPath}/check-answers`,
          ...submitReportController
        },
        {
          method: 'GET',
          path: `${reportPath}/confirmation`,
          ...confirmationController
        }
      ])
    }
  }
}
