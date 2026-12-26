"use client";

export interface FieldErrorProps {
  id: string;
  message?: string | null;
}

export function getFieldErrorProps(
  errorId: string,
  errorMessage?: string | null
): {
  "aria-invalid"?: "true";
  "aria-describedby"?: string;
} {
  if (!errorMessage) {
    return {};
  }
  return {
    "aria-invalid": "true",
    "aria-describedby": errorId,
  };
}

export function FieldError({ id, message }: FieldErrorProps) {
  if (!message) {
    return null;
  }

  return (
    <p id={id} className="field-error">
      {message}
    </p>
  );
}
