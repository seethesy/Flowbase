import { formatBusinessTime } from "../../../shared/time";

// Event dates and New York wall-clock times as the event screens show them.
export const date = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export const time = formatBusinessTime;
