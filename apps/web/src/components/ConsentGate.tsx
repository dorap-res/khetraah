"use client";

import { FieldError, getFieldErrorProps } from "./FieldError";

export interface ConsentGateProps {
  errors: { dpdp?: string; labour?: string };
  dpdpAck: boolean;
  labourAck: boolean;
  onDpdpChange: (checked: boolean) => void;
  onLabourChange: (checked: boolean) => void;
}

export function ConsentGate({
  errors,
  dpdpAck,
  labourAck,
  onDpdpChange,
  onLabourChange,
}: ConsentGateProps) {
  const bothChecked = dpdpAck && labourAck;

  return (
    <fieldset className="consent-gate">
      <legend className="sr-only">
        Required DPDP privacy and Mazdoor labour consent acknowledgements
      </legend>
      <div
        className={`checkbox-field ${errors.dpdp ? "checkbox-field-invalid" : ""}`}
      >
        <label className="checkbox-row" htmlFor="dpdp-ack-checkbox">
          <input
            id="dpdp-ack-checkbox"
            type="checkbox"
            checked={dpdpAck}
            {...getFieldErrorProps("dpdp-ack-checkbox-error", errors.dpdp)}
            onChange={(e) => onDpdpChange(e.target.checked)}
          />
          <span>
            I have reviewed the counsel-approved DPDP privacy notice (minimal sharing, 30-day
            raw audio / 180-day transcript retention, withdrawable anytime).
          </span>
        </label>
        <FieldError id="dpdp-ack-checkbox-error" message={errors.dpdp} />
      </div>
      <div
        className={`checkbox-field ${errors.labour ? "checkbox-field-invalid" : ""}`}
      >
        <label className="checkbox-row" htmlFor="labour-ack-checkbox">
          <input
            id="labour-ack-checkbox"
            type="checkbox"
            checked={labourAck}
            {...getFieldErrorProps("labour-ack-checkbox-error", errors.labour)}
            onChange={(e) => onLabourChange(e.target.checked)}
          />
          <span>
            I acknowledge the Mazdoor labour platform terms: verified adult crews, lawful
            minimum wage protection, and zero continuous worker location surveillance.
          </span>
        </label>
        <FieldError id="labour-ack-checkbox-error" message={errors.labour} />
      </div>
      <p className="consent-helper">
        {bothChecked
          ? "Both notices reviewed. Review the booking details before confirming."
          : "Check both boxes to review terms before booking."}
      </p>
    </fieldset>
  );
}
