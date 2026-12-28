const epoch = Date.UTC(2027, 0, 6);
const milliseconds = 86400000;
const label = new Intl.DateTimeFormat("en-CA", {
  weekday: "short",
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
export const serviceDate = (day: number) =>
  new Date(epoch + (day - 1) * milliseconds);
export const dateLabel = (day: number) => label.format(serviceDate(day));
export const anniversary = (years: number) =>
  1 + (Date.UTC(2027 + years, 0, 6) - epoch) / milliseconds;
export function dayType(day: number) {
  const weekday = serviceDate(day).getUTCDay();
  return weekday === 0 ? "sunday" : weekday === 6 ? "saturday" : "weekday";
}
