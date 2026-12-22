import { t } from './i18n'

// Only a thermal shift changes the marker. A past date alone does not confirm ovulation.
export const ovulationStyle = (confirmed = false) => confirmed
  ? 'border-2 border-solid border-teal-700 text-teal-900 dark:border-teal-300 dark:text-white'
  : 'border-2 border-dashed border-teal-700 text-teal-900 dark:border-teal-300 dark:text-white'

export const ovulationLabel = (confirmed = false) => confirmed
  ? t('Ovulation (BBT-confirmed)')
  : t('Predicted ovulation')
