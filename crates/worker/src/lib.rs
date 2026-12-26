//! KhetRaah v2.0 transactional inbox/outbox worker contracts, SKIP LOCKED leases, and retry backoff.

use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Default retry backoff schedule per Buildbook Section 5: 5s, 30s, 2m, 10m.
pub const DEFAULT_RETRY_BACKOFF_SECS: [i64; 4] = [5, 30, 120, 600];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JobLease {
    pub job_id: Uuid,
    pub queue_name: String,
    pub worker_id: String,
    pub attempt: u32,
    pub max_attempts: u32,
    pub lease_expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeadLetterRecord {
    pub job_id: Uuid,
    pub queue_name: String,
    pub reason: String,
    pub failed_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RetryDecision {
    RetryAt(DateTime<Utc>),
    DeadLetter,
}

/// Computes next retry time for transient 429/503/timeout failures; never auto-retries permanent errors.
#[must_use]
pub fn next_retry_decision(
    now: DateTime<Utc>,
    attempt: u32,
    max_attempts: u32,
    retry_after_secs: Option<i64>,
    is_transient: bool,
) -> RetryDecision {
    if !is_transient || attempt >= max_attempts {
        return RetryDecision::DeadLetter;
    }
    let delay_secs = retry_after_secs.unwrap_or_else(|| {
        let idx = (attempt as usize).min(DEFAULT_RETRY_BACKOFF_SECS.len() - 1);
        DEFAULT_RETRY_BACKOFF_SECS[idx]
    });
    RetryDecision::RetryAt(now + Duration::seconds(delay_secs.max(1)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retry_schedule_follows_buildbook_and_dead_letters_permanent_errors() {
        let now = DateTime::parse_from_rfc3339("2026-12-28T03:30:00Z")
            .unwrap()
            .to_utc();
        assert_eq!(
            next_retry_decision(now, 0, 5, None, true),
            RetryDecision::RetryAt(now + Duration::seconds(5))
        );
        assert_eq!(
            next_retry_decision(now, 1, 5, None, true),
            RetryDecision::RetryAt(now + Duration::seconds(30))
        );
        assert_eq!(
            next_retry_decision(now, 2, 5, None, true),
            RetryDecision::RetryAt(now + Duration::seconds(120))
        );
        assert_eq!(
            next_retry_decision(now, 3, 5, None, true),
            RetryDecision::RetryAt(now + Duration::seconds(600))
        );
        assert_eq!(
            next_retry_decision(now, 0, 5, None, false),
            RetryDecision::DeadLetter
        );
        assert_eq!(
            next_retry_decision(now, 5, 5, None, true),
            RetryDecision::DeadLetter
        );
    }
}
