// Days and numbers in words. The server sends days as "2026-12-18" and times as "19:30", in the restaurant's own time: they're shown as they are.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parts = day => { const [year, month, date] = day.split('-').map(Number); return { date, month: MONTHS[month - 1], weekday: DAYS[new Date(Date.UTC(year, month - 1, date)).getUTCDay()] }; };

export const dayName = day => { const { weekday, date, month } = parts(day); return `${weekday} ${date} ${month}`; };    // Friday 18 December
export const shortDay = (day, today) => (day === today ? 'Today' : parts(day).weekday.slice(0, 3));                       // Fri
export const dateOf = day => parts(day).date;                                                                             // 18
export const count = (many, one, more = one + 's') => `${many} ${many === 1 ? one : more}`;
export const people = many => count(many, 'person', 'people');
