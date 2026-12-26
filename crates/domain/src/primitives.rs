use chrono::{DateTime, Utc};
use rust_decimal::{Decimal, RoundingStrategy};
use serde::{Deserialize, Serialize};
use std::str::FromStr;
use thiserror::Error;
use utoipa::ToSchema;
use uuid::Uuid;

pub const ACRE_TO_HA_CONVERSION_VERSION: &str = "unit-conv-v2.0";

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum DomainError {
    #[error("negative money amount not allowed: {0} paise")]
    NegativeMoney(i64),
    #[error("integer money arithmetic overflow")]
    MoneyOverflow,
    #[error("invalid decimal quantity: {0}")]
    InvalidQuantity(String),
    #[error("quantity must be non-negative: {0}")]
    NegativeQuantity(String),
    #[error(
        "invalid [start, end) time window: start ({start}) must be strictly before end ({end})"
    )]
    InvalidTimeWindow {
        start: DateTime<Utc>,
        end: DateTime<Utc>,
    },
    #[error("sandbox_only fixtures and seed-test operations are forbidden in production")]
    SandboxForbiddenInProduction,
    #[error("unsupported unit conversion from {from:?} to {to:?}")]
    UnsupportedUnitConversion { from: Unit, to: Unit },
}

/// Canonical UUIDv7 entity identifier. Never use external subjects as primary keys.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize, ToSchema,
)]
#[serde(transparent)]
pub struct EntityId(pub Uuid);

impl EntityId {
    #[must_use]
    pub fn new_v7() -> Self {
        Self(Uuid::now_v7())
    }

    #[must_use]
    pub const fn from_uuid(id: Uuid) -> Self {
        Self(id)
    }

    #[must_use]
    pub const fn as_uuid(&self) -> Uuid {
        self.0
    }
}

/// Supported currency (INR only per Buildbook Section 3.2).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub enum Currency {
    #[serde(rename = "INR")]
    Inr,
}

/// Signed integer paise (1 INR = 100 paise). Used for deltas/variances.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, ToSchema,
)]
#[serde(transparent)]
pub struct Paise(pub i64);

impl Paise {
    #[must_use]
    pub const fn new(amount: i64) -> Self {
        Self(amount)
    }

    #[must_use]
    pub const fn value(self) -> i64 {
        self.0
    }

    pub fn checked_add(self, rhs: Self) -> Result<Self, DomainError> {
        self.0
            .checked_add(rhs.0)
            .map(Self)
            .ok_or(DomainError::MoneyOverflow)
    }

    pub fn checked_sub(self, rhs: Self) -> Result<Self, DomainError> {
        self.0
            .checked_sub(rhs.0)
            .map(Self)
            .ok_or(DomainError::MoneyOverflow)
    }
}

/// Non-negative integer paise for prices, totals, budgets, and ledger lines.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, ToSchema,
)]
#[serde(transparent)]
pub struct NonNegativePaise(i64);

impl NonNegativePaise {
    pub const ZERO: Self = Self(0);

    pub fn new(amount: i64) -> Result<Self, DomainError> {
        if amount < 0 {
            return Err(DomainError::NegativeMoney(amount));
        }
        Ok(Self(amount))
    }

    #[must_use]
    pub const fn value(self) -> i64 {
        self.0
    }

    pub fn checked_add(self, rhs: Self) -> Result<Self, DomainError> {
        self.0
            .checked_add(rhs.0)
            .map(Self)
            .ok_or(DomainError::MoneyOverflow)
    }

    /// Deterministic half-up multiplication of rate_paise * quantity (NUMERIC(18,6)).
    pub fn multiply_quantity_half_up(self, qty: Quantity) -> Result<Self, DomainError> {
        let rate_dec = Decimal::from(self.0);
        let product = rate_dec
            .checked_mul(qty.as_decimal())
            .ok_or(DomainError::MoneyOverflow)?;
        let rounded = product.round_dp_with_strategy(0, RoundingStrategy::MidpointAwayFromZero);
        let val = i64::try_from(rounded).map_err(|_| DomainError::MoneyOverflow)?;
        Self::new(val)
    }
}

/// Exact `NUMERIC(18,6)` quantity type with zero floating-point representation.
#[derive(
    Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, ToSchema,
)]
#[serde(transparent)]
pub struct Quantity(#[serde(with = "rust_decimal::serde::str")] Decimal);

impl Quantity {
    pub const SCALE: u32 = 6;

    pub fn from_decimal(value: Decimal) -> Result<Self, DomainError> {
        if value.is_sign_negative() {
            return Err(DomainError::NegativeQuantity(value.to_string()));
        }
        let rescaled =
            value.round_dp_with_strategy(Self::SCALE, RoundingStrategy::MidpointAwayFromZero);
        Ok(Self(rescaled))
    }

    pub fn parse(raw: &str) -> Result<Self, DomainError> {
        let dec =
            Decimal::from_str(raw).map_err(|e| DomainError::InvalidQuantity(e.to_string()))?;
        Self::from_decimal(dec)
    }

    #[must_use]
    pub const fn as_decimal(&self) -> Decimal {
        self.0
    }

    /// Convert quintal -> kg (1 quintal = 100 kg exact) or acre -> ha (1 acre = 0.40468564224 ha).
    pub fn convert(self, from: Unit, to: Unit) -> Result<Self, DomainError> {
        if from == to {
            return Ok(self);
        }
        match (from, to) {
            (Unit::Quintal, Unit::Kg) => Self::from_decimal(self.0 * Decimal::from(100)),
            (Unit::Kg, Unit::Quintal) => Self::from_decimal(self.0 / Decimal::from(100)),
            (Unit::Acre, Unit::Ha) => {
                let factor =
                    Decimal::from_str("0.40468564224").expect("static exact acre-to-ha factor");
                Self::from_decimal(self.0 * factor)
            }
            _ => Err(DomainError::UnsupportedUnitConversion { from, to }),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Unit {
    Acre,
    Ha,
    Kg,
    Quintal,
    WorkerDay,
    Hour,
    Job,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum PriceBasis {
    WorkerDay,
    Hour,
    Acre,
    Job,
    Fixed,
}

/// Half-open `[start, end)` time window invariant.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct TimeWindow {
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
}

impl TimeWindow {
    pub fn new(start: DateTime<Utc>, end: DateTime<Utc>) -> Result<Self, DomainError> {
        if start >= end {
            return Err(DomainError::InvalidTimeWindow { start, end });
        }
        Ok(Self { start, end })
    }

    /// Half-open intervals `[s1, e1)` and `[s2, e2)` overlap iff `s1 < e2 && s2 < e1`.
    /// Touching boundaries (`e1 == s2`) do NOT overlap.
    #[must_use]
    pub fn overlaps(&self, other: &Self) -> bool {
        self.start < other.end && other.start < self.end
    }
}

/// Runtime environment guard preventing sandbox_only fixtures from loading in production.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "lowercase")]
pub enum RuntimeEnvironment {
    Development,
    Test,
    Staging,
    Production,
}

impl RuntimeEnvironment {
    #[must_use]
    pub fn from_env() -> Self {
        let raw = std::env::var("KHETRAAH_ENV")
            .or_else(|_| std::env::var("APP_ENV"))
            .unwrap_or_else(|_| "development".to_string());
        Self::parse(&raw)
    }

    #[must_use]
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "prod" | "production" => Self::Production,
            "staging" | "stage" => Self::Staging,
            "test" | "ci" => Self::Test,
            _ => Self::Development,
        }
    }

    pub fn ensure_sandbox_allowed(self, sandbox_only: bool) -> Result<(), DomainError> {
        if sandbox_only && self == Self::Production {
            return Err(DomainError::SandboxForbiddenInProduction);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn non_negative_paise_rejects_negative_and_rounds_half_up() {
        assert!(NonNegativePaise::new(-1).is_err());
        let rate = NonNegativePaise::new(102_500).unwrap();
        let qty = Quantity::parse("2").unwrap();
        assert_eq!(
            rate.multiply_quantity_half_up(qty).unwrap().value(),
            205_000
        );
    }

    #[test]
    fn quantity_unit_conversions_match_buildbook() {
        let twenty_q = Quantity::parse("20").unwrap();
        let kg = twenty_q.convert(Unit::Quintal, Unit::Kg).unwrap();
        assert_eq!(kg.as_decimal(), Decimal::from(2000));

        let two_acres = Quantity::parse("2").unwrap();
        let ha = two_acres.convert(Unit::Acre, Unit::Ha).unwrap();
        assert_eq!(ha.as_decimal().to_string(), "0.809371");
    }

    #[test]
    fn half_open_time_window_touching_boundaries_do_not_overlap() {
        let t0 = DateTime::parse_from_rfc3339("2027-01-01T03:30:00Z")
            .unwrap()
            .to_utc();
        let t1 = DateTime::parse_from_rfc3339("2027-01-01T05:30:00Z")
            .unwrap()
            .to_utc();
        let t2 = DateTime::parse_from_rfc3339("2027-01-01T07:30:00Z")
            .unwrap()
            .to_utc();

        assert!(TimeWindow::new(t1, t1).is_err());
        let w1 = TimeWindow::new(t0, t1).unwrap();
        let w2 = TimeWindow::new(t1, t2).unwrap();
        assert!(!w1.overlaps(&w2));
    }

    #[test]
    fn production_rejects_sandbox_only() {
        assert!(RuntimeEnvironment::Production
            .ensure_sandbox_allowed(true)
            .is_err());
        assert!(RuntimeEnvironment::Test
            .ensure_sandbox_allowed(true)
            .is_ok());
    }
}
