"use client";

import { FieldError, getFieldErrorProps } from "./FieldError";

export interface ConsentGateCopy {
  legend: string;
  dpdpNotice: string;
  labourTerms: string;
  helperChecked: string;
  helperUnchecked: string;
}

const DEFAULT_COPY: ConsentGateCopy = {
  legend: "Required DPDP privacy and Mazdoor labour consent acknowledgements",
  dpdpNotice:
    "I have reviewed the counsel-approved DPDP privacy notice (minimal sharing, 30-day raw audio / 180-day transcript retention, withdrawable anytime).",
  labourTerms:
    "I acknowledge the Mazdoor labour platform terms: verified adult crews, lawful minimum wage protection, and zero continuous worker location surveillance.",
  helperChecked:
    "Both notices reviewed. Review the booking details before confirming.",
  helperUnchecked: "Check both boxes to review terms before booking.",
};

export interface ConsentGateProps {
  errors: { dpdp?: string; labour?: string };
  dpdpAck: boolean;
  labourAck: boolean;
  onDpdpChange: (checked: boolean) => void;
  onLabourChange: (checked: boolean) => void;
  copy?: ConsentGateCopy;
}

export function ConsentGate({
  errors,
  dpdpAck,
  labourAck,
  onDpdpChange,
  onLabourChange,
  copy = DEFAULT_COPY,
}: ConsentGateProps) {
  const bothChecked = dpdpAck && labourAck;

  return (
    <fieldset className="consent-gate">
      <legend className="sr-only">{copy.legend}</legend>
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
          <span>{copy.dpdpNotice}</span>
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
          <span>{copy.labourTerms}</span>
        </label>
        <FieldError id="labour-ack-checkbox-error" message={errors.labour} />
      </div>
      <p className="consent-helper">
        {bothChecked ? copy.helperChecked : copy.helperUnchecked}
      </p>
    </fieldset>
  );
}
