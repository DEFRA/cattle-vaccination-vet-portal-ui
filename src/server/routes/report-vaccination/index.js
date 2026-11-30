import {
  vaccinationDateController,
  saveVaccinationDateController
} from './vaccination-date-controller.js'
import {
  vaccineBatchDetailsController,
  saveVaccineBatchDetailsController
} from './vaccine-batch-details-controller.js'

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
        }
      ])
    }
  }
}
