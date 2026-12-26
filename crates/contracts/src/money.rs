use std::str::FromStr;

use rust_decimal::prelude::ToPrimitive;
use rust_decimal::{Decimal, RoundingStrategy};
use serde::{Deserialize, Serialize};

use crate::errors::DomainError;

pub const CONVERSION_VERSION_V1: &str = "v1";
pub const ACRE_TO_HA_FACTOR: &str = "0.40468564224";

/// Integer INR paise (1 INR = 100 paise). Zero floating-point arithmetic.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(transparent)]
pub struct Paise(i64);

impl Paise {
    pub const ZERO: Self = Self(0);

    pub fn new(value: i64) -> Result<Self, DomainError> {
        if value < 0 {
            return Err(DomainError::Validation(format!(
                "paise amount must be non-negative, got {value}"
            )));
        }
        Ok(Self(value))
    }

    pub fn value(self) -> i64 {
        self.0
    }

    pub fn checked_add(self, other: Self) -> Result<Self, DomainError> {
        self.0
            .checked_add(other.0)
            .map(Self)
            .ok_or_else(|| DomainError::Validation("paise addition overflow".to_string()))
    }

    pub fn checked_sub(self, other: Self) -> Result<Self, DomainError> {
        let diff = self
            .0
            .checked_sub(other.0)
            .ok_or_else(|| DomainError::Validation("paise subtraction underflow".to_string()))?;
        Self::new(diff)
    }

    pub fn delta_signed(self, baseline: Self) -> i64 {
        self.0 - baseline.0
    }
}

/// Deterministic half-up multiplication of integer paise rate by decimal quantity.
/// Never uses floating-point types.
pub fn compute_line_amount_paise(rate_paise: i64, quantity: Decimal) -> Result<Paise, DomainError> {
    if rate_paise < 0 {
        return Err(DomainError::Validation(
            "rate_paise must be non-negative".to_string(),
        ));
    }
    if quantity <= Decimal::ZERO {
        return Err(DomainError::Validation(
            "quantity must be positive".to_string(),
        ));
    }
    let product = Decimal::from(rate_paise)
        .checked_mul(quantity)
        .ok_or_else(|| DomainError::Validation("quote line arithmetic overflow".to_string()))?;
    let rounded = product.round_dp_with_strategy(0, RoundingStrategy::MidpointAwayFromZero);
    let paise = rounded
        .to_i64()
        .ok_or_else(|| DomainError::Validation("rounded paise out of i64 range".to_string()))?;
    Paise::new(paise)
}

/// Exact decimal conversion: 1 acre = 0.40468564224 ha.
pub fn acre_to_ha_exact(acres: Decimal) -> Result<Decimal, DomainError> {
    if acres <= Decimal::ZERO {
        return Err(DomainError::Validation(
            "acres must be positive".to_string(),
        ));
    }
    let factor = Decimal::from_str(ACRE_TO_HA_FACTOR).expect("valid constant factor");
    acres
        .checked_mul(factor)
        .ok_or_else(|| DomainError::Validation("acre to ha conversion overflow".to_string()))
}

/// NUMERIC(18,6) representation for PostgreSQL storage.
pub fn acre_to_ha_numeric_18_6(acres: Decimal) -> Result<Decimal, DomainError> {
    let exact = acre_to_ha_exact(acres)?;
    Ok(exact.round_dp_with_strategy(6, RoundingStrategy::MidpointAwayFromZero))
}

/// Exact decimal conversion: 1 quintal = 100 kg.
pub fn quintal_to_kg(quintals: Decimal) -> Result<Decimal, DomainError> {
    if quintals <= Decimal::ZERO {
        return Err(DomainError::Validation(
            "quintals must be positive".to_string(),
        ));
    }
    quintals
        .checked_mul(Decimal::from(100))
        .ok_or_else(|| DomainError::Validation("quintal to kg conversion overflow".to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kr001_quote_math_exact_paise() {
        let machine_a_equip = compute_line_amount_paise(102_500, Decimal::from(2)).unwrap();
        let machine_a_total = machine_a_equip
            .checked_add(Paise::new(30_000).unwrap())
            .unwrap()
            .checked_add(Paise::new(5_000).unwrap())
            .unwrap();
        assert_eq!(machine_a_total.value(), 240_000);

        let labour_a_wage = compute_line_amount_paise(50_000, Decimal::from(4)).unwrap();
        let labour_a_total = labour_a_wage
            .checked_add(Paise::new(20_000).unwrap())
            .unwrap()
            .checked_add(Paise::new(4_000).unwrap())
            .unwrap();
        assert_eq!(labour_a_total.value(), 224_000);

        let initial_forecast = machine_a_total.checked_add(labour_a_total).unwrap();
        assert_eq!(initial_forecast.value(), 464_000);

        let machine_b_equip = compute_line_amount_paise(117_500, Decimal::from(2)).unwrap();
        let machine_b_total = machine_b_equip
            .checked_add(Paise::new(30_000).unwrap())
            .unwrap()
            .checked_add(Paise::new(5_000).unwrap())
            .unwrap();
        assert_eq!(machine_b_total.value(), 270_000);
        assert_eq!(machine_b_total.delta_signed(machine_a_total), 30_000);
        assert_eq!(
            machine_b_total.checked_add(labour_a_total).unwrap().value(),
            494_000
        );
    }

    #[test]
    fn unit_conversions_match_kr001_fixture() {
        let ha_exact = acre_to_ha_exact(Decimal::from(2)).unwrap();
        assert_eq!(ha_exact.to_string(), "0.80937128448");
        let ha_6 = acre_to_ha_numeric_18_6(Decimal::from(2)).unwrap();
        assert_eq!(ha_6.to_string(), "0.809371");

        let kg = quintal_to_kg(Decimal::from(20)).unwrap();
        assert_eq!(kg.to_string(), "2000");
    }
}
