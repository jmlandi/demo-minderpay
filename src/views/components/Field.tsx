/**
 * What it is: form field with label, hint and error message.
 * Why it exists: every form follows the same accessible pattern (label tied to the input).
 * Used by: Pix, Charge and agent screens.
 */
export interface FieldProps {
  name: string;
  label: string;
  value?: string;
  type?: 'text' | 'email' | 'tel';
  /** Numeric/decimal keyboard on mobile. */
  inputMode?: 'text' | 'decimal' | 'numeric' | 'email' | 'tel';
  placeholder?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  autofocus?: boolean;
  maxLength?: number;
}

/** Text field with label. */
export function Field(props: FieldProps) {
  const id = `field-${props.name}`;
  const describedBy = props.error ? `${id}-error` : props.hint ? `${id}-hint` : undefined;
  return (
    <div class={`m-field${props.error ? ' m-field--error' : ''}`}>
      <label class="m-field__label" for={id}>
        {props.label}
      </label>
      <input
        class="m-field__input"
        id={id}
        name={props.name}
        type={props.type ?? 'text'}
        inputmode={props.inputMode}
        value={props.value}
        placeholder={props.placeholder}
        required={props.required}
        autofocus={props.autofocus}
        maxlength={props.maxLength}
        aria-invalid={props.error ? 'true' : undefined}
        aria-describedby={describedBy}
        autocomplete="off"
      />
      {props.error ? (
        <p class="m-field__error" id={`${id}-error`}>
          {props.error}
        </p>
      ) : props.hint ? (
        <p class="m-field__hint" id={`${id}-hint`}>
          {props.hint}
        </p>
      ) : null}
    </div>
  );
}
