// One timestamp style for every email: `Dec 26, 2026, 09:41 UTC`.
export const formatMailTimestamp = (date: Date | string | number): string =>
  `${new Date(date).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  })} UTC`;
