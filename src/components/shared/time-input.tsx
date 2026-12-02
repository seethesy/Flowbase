import { useEffect, useRef, useState, type ChangeEvent, type ComponentProps } from "react";
import { T, useCopy } from "../../app/copy";
import { formatBusinessTime, parseTimeText } from "../../../shared/time";

type TimeProps = Omit<ComponentProps<"input">, "type" | "value" | "onChange"> & {
  value?: string | null;
  onChange?: (event: ChangeEvent<HTMLInputElement>) => void;
};

function emit(onChange: TimeProps["onChange"], value: string) {
  onChange?.({ target: { value }, currentTarget: { value } } as ChangeEvent<HTMLInputElement>);
}

// A time typed as text (FLOW-434, A1: C): "7pm", "7:30 PM" or "19:30". The
// parent still receives the stored HH:mm value the calendar, Google Calendar
// sync and DST conversion use. Text it can't read is refused: the box says how
// to write a time, is marked invalid, and the field keeps its last good time.
// Leaving the box shows the time back as "7:30 PM". An empty box clears it.
export function TimeInput({ value = "", onChange, "aria-label": label = "Time", disabled, required, className, id }: TimeProps) {
  const shown = formatBusinessTime(value ?? "");
  const [text, setText] = useState(shown);
  const [invalid, setInvalid] = useState(false);
  const focused = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const hint = useCopy("shared.time-input.use-a-time-like", "Use a time like 7:30 PM");
  const placeholder = useCopy("shared.time-input.placeholder", "7:30 PM");
  // A new value from outside (a reset, another field's change) shows unless
  // the person is typing here.
  useEffect(() => {
    if (!focused.current) {
      setText(shown);
      setInvalid(false);
    }
  }, [shown]);
  useEffect(() => {
    input.current?.setCustomValidity(invalid ? hint : "");
  }, [invalid, hint]);
  const change = (next: string) => {
    setText(next);
    if (!next.trim()) {
      setInvalid(false);
      if (value) emit(onChange, "");
      return;
    }
    const parsed = parseTimeText(next);
    setInvalid(parsed === null);
    if (parsed !== null && parsed !== value) emit(onChange, parsed);
  };
  return <span className={`time-input ${className ?? ""}`}>
    <input ref={input} id={id} type="text" autoComplete="off" aria-label={label}
      placeholder={placeholder} data-copy-id="shared.time-input.placeholder" value={text} disabled={disabled} required={required} aria-invalid={invalid || undefined}
      onFocus={() => { focused.current = true; }}
      onChange={(event) => change(event.target.value)}
      onBlur={() => {
        focused.current = false;
        if (!invalid) setText(formatBusinessTime(value ?? ""));
      }} />
    {invalid && <small className="time-input__error" role="alert"><T id="shared.time-input.use-a-time-like">Use a time like 7:30 PM</T></small>}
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
