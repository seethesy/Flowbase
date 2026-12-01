import type { ChangeEvent, ComponentProps } from "react";
import { T } from "../../app/copy";
import { Dropdown } from "../ui/Dropdown";

type TimeProps = Omit<ComponentProps<"input">, "type" | "value" | "onChange"> & {
  value?: string | null;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
};

function emit(onChange: TimeProps["onChange"], value: string) {
  onChange?.({ target: { value }, currentTarget: { value } } as ChangeEvent<HTMLInputElement>);
}

// A predictable 12-hour control on devices set to either clock style. The
// parent still receives the existing HH:mm value used by APIs and forms.
export function TimeInput({ value = "", onChange, "aria-label": label = "Time", disabled, required, className }: TimeProps) {
  const match = /^(\d{2}):(\d{2})$/.exec(value ?? "");
  const hour24 = match ? Number(match[1]) : null;
  const hour = hour24 === null ? "" : String(hour24 % 12 || 12);
  const minute = match?.[2] ?? "00";
  const period = hour24 === null || hour24 < 12 ? "AM" : "PM";
  const change = (nextHour: string, nextMinute: string, nextPeriod: string) => {
    if (!nextHour) return emit(onChange, "");
    const h = Number(nextHour) % 12 + (nextPeriod === "PM" ? 12 : 0);
    emit(onChange, `${String(h).padStart(2, "0")}:${nextMinute}`);
  };
  return <span className={`time-input ${className ?? ""}`}>
    <Dropdown aria-label={`${label} hour`} value={hour} required={required} disabled={disabled}
      onChange={(e) => change(e.target.value, minute, period)}>
      <option value="">—</option>
      {Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
    </Dropdown>
    <span aria-hidden="true">:</span>
    <Dropdown aria-label={`${label} minute`} value={minute} disabled={disabled}
      onChange={(e) => change(hour || "12", e.target.value, period)}>
      {Array.from({ length: 60 }, (_, i) => <option key={i} value={String(i).padStart(2, "0")}>{String(i).padStart(2, "0")}</option>)}
    </Dropdown>
    <Dropdown aria-label={`${label} AM or PM`} value={period} disabled={disabled}
      onChange={(e) => change(hour || "12", minute, e.target.value)}>
      <option value="AM">AM</option><option value="PM">PM</option>
    </Dropdown>
    {value && !required && <button type="button" disabled={disabled} aria-label={`${label} clear`} onClick={() => emit(onChange, "")}><T id="shared.time-input.clear">Clear</T></button>}
  </span>;
}

export function DateTimeInput({ value = "", onChange, "aria-label": label = "Date and time", ...rest }: TimeProps) {
  const [date, time = ""] = (value ?? "").split("T");
  return <span className="date-time-input">
    <input type="date" aria-label={`${label} date`} value={date ?? ""} disabled={rest.disabled}
      onChange={(e) => emit(onChange, e.target.value ? `${e.target.value}T${time || "00:00"}` : "")} />
    <TimeInput {...rest} aria-label={`${label} time`} value={time} onChange={(e) => emit(onChange, date ? `${date}T${e.target.value}` : "")} />
  </span>;
}
