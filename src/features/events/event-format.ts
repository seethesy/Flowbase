import { formatBusinessDate, formatBusinessTime } from "../../../shared/time";

// Event dates and New York wall-clock times as the event screens show them.
export const date = (value: string) => formatBusinessDate(value);
export const time = formatBusinessTime;
