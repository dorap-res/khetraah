"use client";

import { FieldError, getFieldErrorProps } from "./FieldError";

export interface ConsentGateProps {
  errors: { dpdp?: string; labour?: string };
  dpdpAck: boolean;
  labourAck: boolean;
  onDpdpChange: (checked: boolean) => void;
  onLabourChange: (checked: boolean) => void;
  legend?: string;
  dpdpLabel?: string;
  labourLabel?: string;
  helperChecked?: string;
  helperUnchecked?: string;
  quoteSummaryTitle?: string;
  quoteSummaryBody?: string;
}

export function ConsentGate({
  errors,
  dpdpAck,
  labourAck,
  onDpdpChange,
  onLabourChange,
  legend = "Required privacy and fair-wage confirmations before booking",
  dpdpLabel = "Share my village and work date with this crew (withdraw anytime).",
  labourLabel = "Confirm fair daily wage and no worker location tracking.",
  helperChecked = "Both boxes checked. You can now review and book a crew.",
  helperUnchecked = "Check both boxes above to book.",
  quoteSummaryTitle,
  quoteSummaryBody,
}: ConsentGateProps) {
  const bothChecked = dpdpAck && labourAck;

  return (
    <fieldset className="consent-gate">
      <legend className="sr-only">{legend}</legend>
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
          <span>{dpdpLabel}</span>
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
          <span>{labourLabel}</span>
        </label>
        <FieldError id="labour-ack-checkbox-error" message={errors.labour} />
      </div>
      {quoteSummaryBody && (
        <div className="consent-quote-summary">
          {quoteSummaryTitle && <strong>{quoteSummaryTitle}: </strong>}
          <span>{quoteSummaryBody}</span>
        </div>
      )}
      <p className="consent-helper">
        {bothChecked ? helperChecked : helperUnchecked}
      </p>
    </fieldset>
  );
}
