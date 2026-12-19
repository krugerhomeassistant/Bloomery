import { t } from './i18n'

// Only a thermal shift changes the marker. A past date alone does not confirm ovulation.
export const ovulationStyle = (confirmed = false) => confirmed
  ? 'border-2 border-solid border-teal-500 bg-teal-50 text-teal-600'
  : 'border-2 border-dashed border-teal-400 bg-teal-50 text-teal-600'

export const ovulationLabel = (confirmed = false) => confirmed
  ? t('Ovulation (BBT-confirmed)')
  : t('Predicted ovulation')
