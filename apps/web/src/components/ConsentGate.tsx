"use client";

export interface ConsentGateProps {
  dpdpAck: boolean;
  labourAck: boolean;
  onDpdpChange: (checked: boolean) => void;
  onLabourChange: (checked: boolean) => void;
}

export function ConsentGate({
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
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={dpdpAck}
          onChange={(e) => onDpdpChange(e.target.checked)}
        />
        <span>
          I have reviewed the counsel-approved DPDP privacy notice (minimal
          sharing, 30-day raw audio / 180-day transcript retention, withdrawable
          anytime).
        </span>
      </label>
      <label className="checkbox-row">
        <input
          type="checkbox"
          checked={labourAck}
          onChange={(e) => onLabourChange(e.target.checked)}
        />
        <span>
          I acknowledge the Mazdoor labour platform terms: verified adult crews,
          lawful minimum wage protection, and zero continuous worker location
          surveillance.
        </span>
      </label>
      <p className="consent-helper">
        {bothChecked
          ? "Both notices reviewed. Use Review & Confirm Booking below for explicit final confirmation."
          : "Check both boxes to review terms before booking."}
      </p>
    </fieldset>
  );
}
