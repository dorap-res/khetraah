//! Strictly integer-paise money arithmetic (zero floating-point arithmetic).
//! Engineering Buildbook v2.0 Section 2 (L37): "INR integer paise; no floating financial arithmetic."

use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const PAISE_PER_INR: i64 = 100;
pub const BPS_SCALE: i128 = 10_000;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum MoneyError {
    #[error("monetary amount cannot be negative: {0} paise")]
    NegativeAmount(i64),
    #[error("integer overflow in paise arithmetic")]
    Overflow,
}

/// Monetary amount in Indian Paise (100 paise = INR 1).
#[derive(
    Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize,
)]
#[serde(transparent)]
pub struct Paise(pub i64);

impl Paise {
    pub const ZERO: Self = Self(0);

    pub fn from_inr(inr: i64) -> Result<Self, MoneyError> {
        inr.checked_mul(PAISE_PER_INR)
            .map(Self)
            .ok_or(MoneyError::Overflow)
    }

    pub fn non_negative(paise: i64) -> Result<Self, MoneyError> {
        if paise < 0 {
            return Err(MoneyError::NegativeAmount(paise));
        }
        Ok(Self(paise))
    }

    pub const fn as_i64(self) -> i64 {
        self.0
    }

    pub fn checked_add(self, rhs: Self) -> Result<Self, MoneyError> {
        self.0
            .checked_add(rhs.0)
            .map(Self)
            .ok_or(MoneyError::Overflow)
    }

    pub fn checked_sub(self, rhs: Self) -> Result<Self, MoneyError> {
        self.0
            .checked_sub(rhs.0)
            .map(Self)
            .ok_or(MoneyError::Overflow)
    }
}

/// Computes `numerator / denominator` in integer basis points (10_000 = 100.00%) using
/// deterministic half-up rounding, with zero floating-point arithmetic.
/// If `denominator <= 0`: returns `0` when `numerator <= 0`, or `10_000` when `numerator > 0`.
pub fn ratio_bps_half_up(numerator: i64, denominator: i64) -> u32 {
    if numerator <= 0 {
        return 0;
    }
    if denominator <= 0 {
        return 10_000;
    }
    let num = i128::from(numerator);
    let den = i128::from(denominator);
    let scaled = num * BPS_SCALE + (den / 2);
    let bps = scaled / den;
    u32::try_from(bps).unwrap_or(u32::MAX)
}

/// Exact integer cross-multiplication check: `numerator / denominator < threshold_bps / 10_000`.
pub fn is_strictly_below_bps(numerator: i64, denominator: i64, threshold_bps: u32) -> bool {
    if denominator <= 0 {
        return numerator <= 0;
    }
    i128::from(numerator) * BPS_SCALE < i128::from(denominator) * i128::from(threshold_bps)
}

/// Exact integer cross-multiplication check: `numerator / denominator >= threshold_bps / 10_000`.
pub fn is_at_least_bps(numerator: i64, denominator: i64, threshold_bps: u32) -> bool {
    if denominator <= 0 {
        return numerator > 0;
    }
    i128::from(numerator) * BPS_SCALE >= i128::from(denominator) * i128::from(threshold_bps)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paise_arithmetic_and_bps_ratios_are_exact() {
        let rev = Paise::from_inr(22_176).unwrap();
        let var_cost = Paise::from_inr(12_996).unwrap();
        assert_eq!(rev.as_i64(), 2_217_600);
        // 12,996 / 22,176 = 58.60389% -> 5860 bps
        assert_eq!(ratio_bps_half_up(var_cost.as_i64(), rev.as_i64()), 5_860);
        assert!(is_strictly_below_bps(110_000, 2_217_600, 500)); // 4.96% < 5%
        assert!(!is_strictly_below_bps(140_400, 2_217_600, 500)); // 6.33% >= 5%
        assert!(is_at_least_bps(1_000_000, 2_000_000, 5_000)); // 50% >= 50%
        assert!(!is_at_least_bps(999_999, 2_000_000, 5_000));
    }
}
