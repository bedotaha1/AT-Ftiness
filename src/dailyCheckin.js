export const DAILY_CHECKIN_NOTES_MAX = 500

export const DAILY_CHECKIN_QUESTIONS = [
  {
    key: 'day_rating',
    question: 'How was yesterday?',
    options: [
      { value: 'great', label: 'Great' },
      { value: 'okay', label: 'Okay' },
      { value: 'difficult', label: 'Difficult' },
    ],
  },
  {
    key: 'nutrition_adherence',
    question: 'How well did you follow your nutrition plan?',
    options: [
      { value: 'fully_on_plan', label: 'Fully on plan' },
      { value: 'mostly_on_plan', label: 'Mostly on plan' },
      { value: 'off_plan', label: 'Off plan' },
    ],
  },
  {
    key: 'training_adherence',
    question: 'How did you follow your training plan?',
    options: [
      { value: 'followed_plan', label: 'Followed the plan' },
      { value: 'partially_followed_plan', label: 'Partially followed the plan' },
      { value: 'did_not_follow_plan', label: 'Did not follow the plan' },
    ],
  },
  {
    key: 'recovery',
    question: 'How was your recovery?',
    options: [
      { value: 'good', label: 'Good' },
      { value: 'average', label: 'Average' },
      { value: 'poor', label: 'Poor' },
    ],
  },
  {
    key: 'obstacle',
    question: 'What was your main obstacle?',
    options: [
      { value: 'no_major_obstacle', label: 'No major obstacle' },
      { value: 'hunger_nutrition', label: 'Hunger or nutrition' },
      { value: 'time_training_other', label: 'Time, training, or something else' },
    ],
  },
]

const pad = value => String(value).padStart(2, '0')

export function getLocalDateString(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function getYesterdayLocalDateString() {
  const date = new Date()
  date.setDate(date.getDate() - 1)
  return getLocalDateString(date)
}

export function formatCheckinDate(dateStr, options) {
  if (!dateStr) return ''
  const [year, month, day] = dateStr.split('-').map(Number)
  if (!year || !month || !day) return dateStr
  return new Date(year, month - 1, day).toLocaleDateString(
    undefined,
    options || { weekday: 'short', month: 'short', day: 'numeric' }
  )
}

export function getCheckinOption(questionKey, value) {
  const question = DAILY_CHECKIN_QUESTIONS.find(item => item.key === questionKey)
  return question?.options.find(option => option.value === value) || null
}

export function getCheckinAnswerTone(questionKey, value) {
  if (questionKey === 'day_rating') {
    return value === 'great' ? 'green' : value === 'okay' ? 'amber' : 'red'
  }
  if (questionKey === 'nutrition_adherence') {
    return value === 'fully_on_plan' ? 'green' : value === 'mostly_on_plan' ? 'amber' : 'red'
  }
  if (questionKey === 'training_adherence') {
    return value === 'followed_plan' ? 'green' : value === 'partially_followed_plan' ? 'amber' : 'red'
  }
  if (questionKey === 'recovery') {
    return value === 'good' ? 'green' : value === 'average' ? 'amber' : 'red'
  }
  if (questionKey === 'obstacle') {
    return value === 'no_major_obstacle' ? 'green' : value === 'hunger_nutrition' ? 'amber' : 'slate'
  }
  return 'slate'
}

export function checkinNeedsAttention(checkin) {
  if (!checkin) return false
  return (
    checkin.day_rating === 'difficult' ||
    checkin.recovery === 'poor' ||
    checkin.nutrition_adherence === 'off_plan' ||
    checkin.training_adherence === 'did_not_follow_plan'
  )
}
