use std::str::FromStr;
use std::time::Duration as StdDuration;

use chrono::{DateTime, Duration, Utc};
use khetraah_domain::{
    compute_batch_status, reprice_after_withdrawal, solve_route_batch,
    summarize_cluster_unit_economics, validate_mazdoor_unlock, AllocationMode, BatchMember,
    BatchSolveRequest, BatchStatus, ClusterFeatureFlags, ClusterUnitEconomicsSummary,
    DispatchAllocation, DomainError, DomainResult, MemberState, RepriceOutcome, RouteBatch,
    ServiceCategory, TelemetryOutcome, TimeInterval, UnitEconomicsEvent,
    DEFAULT_CLUSTER_FIXED_OVERHEAD_PAISE,
};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::{Row, SqlitePool};
use uuid::Uuid;

const MIGRATION_SQL: &str = include_str!("../../../db/migrations/0001_mac08_route_batching.sql");

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuditEvent {
    pub audit_id: Uuid,
    pub aggregate_type: String,
    pub aggregate_id: String,
    pub actor_role: String,
    pub actor_id: String,
    pub action: String,
    pub details: serde_json::Value,
    pub occurred_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FeatureFlagDecision {
    pub cluster_id: String,
    pub yantra_enabled: bool,
    pub mazdoor_enabled: bool,
    pub mac08_batching_enabled: bool,
    pub kill_switch_reason: Option<String>,
    pub actor_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MemberConfirmInput {
    pub farmer_id: String,
    pub expected_revision: i64,
    pub terms_hash: String,
    pub acknowledged_total_paise: i64,
    pub consent_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineClaimRecord {
    pub claim_id: Uuid,
    pub machine_id: String,
    pub batch_id: Option<Uuid>,
    pub task_id: Option<String>,
    pub start_ts: DateTime<Utc>,
    pub end_ts: DateTime<Utc>,
    pub state: String,
}

#[derive(Clone)]
pub struct Storage {
    pool: SqlitePool,
}

impl Storage {
    pub async fn connect(database_url: &str, max_connections: u32) -> DomainResult<Self> {
        let opts = SqliteConnectOptions::from_str(database_url)
            .map_err(|e| DomainError::Storage(e.to_string()))?
            .create_if_missing(true)
            .foreign_keys(true)
            .busy_timeout(StdDuration::from_secs(10))
            .journal_mode(if database_url.contains(":memory:") {
                SqliteJournalMode::Memory
            } else {
                SqliteJournalMode::Wal
            });

        let pool = SqlitePoolOptions::new()
            .max_connections(max_connections)
            .connect_with(opts)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        let storage = Self { pool };
        storage.run_migrations().await?;
        Ok(storage)
    }

    pub async fn connect_in_memory() -> DomainResult<Self> {
        Self::connect("sqlite::memory:", 1).await
    }

    pub async fn run_migrations(&self) -> DomainResult<()> {
        sqlx::raw_sql(MIGRATION_SQL)
            .execute(&self.pool)
            .await
            .map_err(|e| DomainError::Storage(format!("migration failed: {e}")))?;
        Ok(())
    }

    pub async fn get_cluster_flags(
        &self,
        cluster_id: &str,
        now: DateTime<Utc>,
    ) -> DomainResult<ClusterFeatureFlags> {
        let row = sqlx::query(
            r#"
            SELECT cluster_id, yantra_enabled, mazdoor_enabled, mac08_batching_enabled,
                   kill_switch_reason, updated_by, updated_at
            FROM cluster_feature_flags
            WHERE cluster_id = ?1
            "#,
        )
        .bind(cluster_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        match row {
            Some(r) => Ok(ClusterFeatureFlags {
                cluster_id: r.get("cluster_id"),
                yantra_enabled: r.get::<i64, _>("yantra_enabled") != 0,
                mazdoor_enabled: r.get::<i64, _>("mazdoor_enabled") != 0,
                mac08_batching_enabled: r.get::<i64, _>("mac08_batching_enabled") != 0,
                kill_switch_reason: r.get("kill_switch_reason"),
                updated_by: r.get("updated_by"),
                updated_at: parse_dt(r.get("updated_at"))?,
            }),
            None => Ok(ClusterFeatureFlags::machinery_first_default(
                cluster_id, now,
            )),
        }
    }

    pub async fn decide_cluster_flags(
        &self,
        decision: FeatureFlagDecision,
        now: DateTime<Utc>,
    ) -> DomainResult<ClusterFeatureFlags> {
        if decision.mazdoor_enabled {
            let summary = self
                .get_unit_economics_summary(
                    &decision.cluster_id,
                    DEFAULT_CLUSTER_FIXED_OVERHEAD_PAISE,
                )
                .await?;
            validate_mazdoor_unlock(
                &decision.cluster_id,
                summary.machinery_seasonal_contribution_paise,
            )?;
        }

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        sqlx::query(
            r#"
            INSERT INTO cluster_feature_flags (
                cluster_id, yantra_enabled, mazdoor_enabled, mac08_batching_enabled,
                kill_switch_reason, updated_by, updated_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(cluster_id) DO UPDATE SET
                yantra_enabled = excluded.yantra_enabled,
                mazdoor_enabled = excluded.mazdoor_enabled,
                mac08_batching_enabled = excluded.mac08_batching_enabled,
                kill_switch_reason = excluded.kill_switch_reason,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at
            "#,
        )
        .bind(&decision.cluster_id)
        .bind(i64::from(decision.yantra_enabled))
        .bind(i64::from(decision.mazdoor_enabled))
        .bind(i64::from(decision.mac08_batching_enabled))
        .bind(&decision.kill_switch_reason)
        .bind(&decision.actor_id)
        .bind(now.to_rfc3339())
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        insert_audit_tx(
            &mut tx,
            "CLUSTER_FEATURE_FLAGS",
            &decision.cluster_id,
            "OPS",
            &decision.actor_id,
            "feature_flags.decided",
            &serde_json::to_value(&decision).unwrap_or_default(),
            now,
        )
        .await?;

        tx.commit()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        Ok(ClusterFeatureFlags {
            cluster_id: decision.cluster_id,
            yantra_enabled: decision.yantra_enabled,
            mazdoor_enabled: decision.mazdoor_enabled,
            mac08_batching_enabled: decision.mac08_batching_enabled,
            kill_switch_reason: decision.kill_switch_reason,
            updated_by: decision.actor_id,
            updated_at: now,
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn insert_machine_claim(
        &self,
        machine_id: &str,
        batch_id: Option<Uuid>,
        task_id: Option<&str>,
        start_ts: DateTime<Utc>,
        end_ts: DateTime<Utc>,
        state: &str,
        expires_at: Option<DateTime<Utc>>,
        now: DateTime<Utc>,
    ) -> DomainResult<MachineClaimRecord> {
        let mut conn = self
            .pool
            .acquire()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        sqlx::query("BEGIN IMMEDIATE")
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        let result = async {
            if matches!(state, "HELD" | "CONFIRMED" | "IN_SERVICE" | "MAINTENANCE") {
                let conflict: i64 = sqlx::query_scalar(
                    r#"
                    SELECT COUNT(1) FROM machine_claims
                    WHERE machine_id = ?1
                      AND state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE')
                      AND start_ts < ?3
                      AND ?2 < end_ts
                    "#,
                )
                .bind(machine_id)
                .bind(start_ts.to_rfc3339())
                .bind(end_ts.to_rfc3339())
                .fetch_one(&mut *conn)
                .await
                .map_err(|e| DomainError::Storage(e.to_string()))?;

                if conflict > 0 {
                    return Err(DomainError::SlotConflict {
                        detail: format!(
                            "asset '{machine_id}' already has an active overlapping claim for [{}..{})",
                            start_ts.to_rfc3339(),
                            end_ts.to_rfc3339()
                        ),
                    });
                }
            }

            let claim_id = Uuid::new_v4();
            sqlx::query(
                r#"
                INSERT INTO machine_claims (
                    claim_id, machine_id, batch_id, task_id, start_ts, end_ts,
                    state, expires_at, row_version, created_at
                )
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, ?9)
                "#,
            )
            .bind(claim_id.to_string())
            .bind(machine_id)
            .bind(batch_id.map(|b| b.to_string()))
            .bind(task_id)
            .bind(start_ts.to_rfc3339())
            .bind(end_ts.to_rfc3339())
            .bind(state)
            .bind(expires_at.map(|e| e.to_rfc3339()))
            .bind(now.to_rfc3339())
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            Ok(MachineClaimRecord {
                claim_id,
                machine_id: machine_id.to_string(),
                batch_id,
                task_id: task_id.map(|t| t.to_string()),
                start_ts,
                end_ts,
                state: state.to_string(),
            })
        }
        .await;

        match result {
            Ok(rec) => {
                sqlx::query("COMMIT")
                    .execute(&mut *conn)
                    .await
                    .map_err(|e| DomainError::Storage(e.to_string()))?;
                Ok(rec)
            }
            Err(err) => {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                Err(err)
            }
        }
    }

    pub async fn create_route_batch(
        &self,
        mut req: BatchSolveRequest,
        actor_id: &str,
        now: DateTime<Utc>,
    ) -> DomainResult<RouteBatch> {
        let flags = self.get_cluster_flags(&req.cluster_id, now).await?;
        flags.ensure_batching_allowed()?;

        // Load active persisted machine claims for this asset so solver respects live calendar.
        let claim_rows = sqlx::query(
            r#"
            SELECT start_ts, end_ts FROM machine_claims
            WHERE machine_id = ?1
              AND state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE')
            "#,
        )
        .bind(&req.asset_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        for r in claim_rows {
            req.existing_claims.push(TimeInterval {
                start: parse_dt(r.get("start_ts"))?,
                end: parse_dt(r.get("end_ts"))?,
            });
        }

        let batch = solve_route_batch(&req, now)?;

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        sqlx::query(
            r#"
            INSERT INTO route_batches (
                batch_id, cluster_id, provider_id, asset_id, operation, coarse_zone,
                allocation_mode, total_dispatch_paise, protected_confirmed_shortfall_paise,
                predicted_total_travel_minutes, shift_start, shift_end, status,
                row_version, created_at, updated_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)
            "#,
        )
        .bind(batch.batch_id.to_string())
        .bind(&batch.cluster_id)
        .bind(&batch.provider_id)
        .bind(&batch.asset_id)
        .bind(&batch.operation)
        .bind(&batch.coarse_zone)
        .bind(batch.allocation_mode.as_str())
        .bind(batch.total_dispatch_paise)
        .bind(batch.protected_confirmed_shortfall_paise)
        .bind(batch.predicted_total_travel_minutes)
        .bind(batch.shift_start.to_rfc3339())
        .bind(batch.shift_end.to_rfc3339())
        .bind(batch.status.as_str())
        .bind(batch.row_version)
        .bind(batch.created_at.to_rfc3339())
        .bind(batch.updated_at.to_rfc3339())
        .execute(&mut *tx)
        .await
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        for m in &batch.members {
            sqlx::query(
                r#"
                INSERT INTO batch_members (
                    batch_id, task_id, sequence_index, farmer_id, farmer_name, farmer_phone,
                    plot_location_exact, coarse_zone, farmer_opt_in, scheduled_start, scheduled_end,
                    travel_minutes_from_prev, setup_buffer_minutes, duration_minutes,
                    base_machine_amount_paise, operator_wage_paise, min_operator_wage_paise,
                    platform_fee_paise, dispatch_share_paise, total_quote_paise,
                    accepted_dispatch_share_paise, accepted_total_paise, weight,
                    cancellation_terms, quote_revision, terms_hash, consent_id, state, updated_at
                )
                VALUES (
                    ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16,
                    ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26, ?27, ?28, ?29
                )
                "#,
            )
            .bind(batch.batch_id.to_string())
            .bind(&m.task_id)
            .bind(m.sequence_index as i64)
            .bind(&m.farmer_id)
            .bind(&m.farmer_name)
            .bind(&m.farmer_phone)
            .bind(&m.plot_location_exact)
            .bind(&m.coarse_zone)
            .bind(i64::from(m.farmer_opt_in))
            .bind(m.scheduled_start.to_rfc3339())
            .bind(m.scheduled_end.to_rfc3339())
            .bind(m.travel_minutes_from_prev)
            .bind(m.setup_buffer_minutes)
            .bind(m.duration_minutes)
            .bind(m.base_machine_amount_paise)
            .bind(m.operator_wage_paise)
            .bind(m.min_operator_wage_paise)
            .bind(m.platform_fee_paise)
            .bind(m.dispatch_share_paise)
            .bind(m.total_quote_paise)
            .bind(m.accepted_dispatch_share_paise)
            .bind(m.accepted_total_paise)
            .bind(m.weight)
            .bind(&m.cancellation_terms)
            .bind(m.quote_revision)
            .bind(&m.terms_hash)
            .bind(&m.consent_id)
            .bind(m.state.as_str())
            .bind(m.updated_at.to_rfc3339())
            .execute(&mut *tx)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        }

        for alloc in &batch.allocations {
            sqlx::query(
                r#"
                INSERT INTO dispatch_allocations (
                    allocation_id, batch_id, task_id, allocation_revision, allocation_mode,
                    weight, allocated_paise, price_protected, created_at
                )
                VALUES (?1, ?2, ?3, 1, ?4, ?5, ?6, ?7, ?8)
                "#,
            )
            .bind(Uuid::new_v4().to_string())
            .bind(batch.batch_id.to_string())
            .bind(&alloc.task_id)
            .bind(batch.allocation_mode.as_str())
            .bind(alloc.weight)
            .bind(alloc.allocated_paise)
            .bind(i64::from(alloc.price_protected))
            .bind(now.to_rfc3339())
            .execute(&mut *tx)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        }

        insert_audit_tx(
            &mut tx,
            "ROUTE_BATCH",
            &batch.batch_id.to_string(),
            "PROVIDER",
            actor_id,
            "batch.proposed",
            &serde_json::json!({
                "cluster_id": batch.cluster_id,
                "asset_id": batch.asset_id,
                "member_count": batch.members.len(),
                "total_dispatch_paise": batch.total_dispatch_paise,
                "predicted_total_travel_minutes": batch.predicted_total_travel_minutes
            }),
            now,
        )
        .await?;

        tx.commit()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        Ok(batch)
    }

    pub async fn get_route_batch(&self, batch_id: Uuid) -> DomainResult<RouteBatch> {
        let mut conn = self
            .pool
            .acquire()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;
        load_route_batch_conn(&mut conn, batch_id).await
    }

    /// `POST /batches/:id/members/:task/propose`:
    /// Issues/refreshes the allocated quote proposal for a specific member task, enforcing
    /// individual farmer opt-in and recording an audit trail.
    pub async fn propose_member_quote(
        &self,
        batch_id: Uuid,
        task_id: &str,
        actor_id: &str,
        now: DateTime<Utc>,
    ) -> DomainResult<BatchMember> {
        let batch = self.get_route_batch(batch_id).await?;
        let flags = self.get_cluster_flags(&batch.cluster_id, now).await?;
        flags.ensure_batching_allowed()?;

        let member = batch
            .members
            .iter()
            .find(|m| m.task_id == task_id)
            .ok_or_else(|| {
                DomainError::NotFound(format!("task '{task_id}' not found in batch '{batch_id}'"))
            })?
            .clone();

        if !member.farmer_opt_in {
            return Err(DomainError::OptInRequired {
                task_id: task_id.to_string(),
            });
        }

        if member.state != MemberState::Proposed {
            return Err(DomainError::InvalidStateTransition {
                task_id: task_id.to_string(),
                from: member.state.as_str().to_string(),
                to: MemberState::Proposed.as_str().to_string(),
            });
        }

        let mut tx = self
            .pool
            .begin()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        insert_audit_tx(
            &mut tx,
            "ROUTE_BATCH",
            &batch_id.to_string(),
            "PROVIDER",
            actor_id,
            "batch.member_quote_proposed",
            &serde_json::json!({
                "task_id": member.task_id,
                "quote_revision": member.quote_revision,
                "dispatch_share_paise": member.dispatch_share_paise,
                "total_quote_paise": member.total_quote_paise,
                "terms_hash": member.terms_hash
            }),
            now,
        )
        .await?;

        tx.commit()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        Ok(member)
    }

    pub async fn confirm_member_opt_in(
        &self,
        batch_id: Uuid,
        task_id: &str,
        input: MemberConfirmInput,
        now: DateTime<Utc>,
    ) -> DomainResult<BatchMember> {
        let mut conn = self
            .pool
            .acquire()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        sqlx::query("BEGIN IMMEDIATE")
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        let result = async {
            let mut batch = load_route_batch_conn(&mut conn, batch_id).await?;
            let member = batch
                .members
                .iter_mut()
                .find(|m| m.task_id == task_id)
                .ok_or_else(|| {
                    DomainError::NotFound(format!(
                        "task '{task_id}' not found in batch '{batch_id}'"
                    ))
                })?;

            if member.farmer_id != input.farmer_id {
                return Err(DomainError::Forbidden(format!(
                    "farmer '{}' cannot confirm task '{task_id}'",
                    input.farmer_id
                )));
            }
            if !member.farmer_opt_in {
                return Err(DomainError::OptInRequired {
                    task_id: task_id.to_string(),
                });
            }
            if member.state != MemberState::Proposed {
                return Err(DomainError::InvalidStateTransition {
                    task_id: task_id.to_string(),
                    from: member.state.as_str().to_string(),
                    to: MemberState::FarmerConfirmed.as_str().to_string(),
                });
            }
            if member.quote_revision != input.expected_revision
                || member.terms_hash != input.terms_hash
            {
                return Err(DomainError::StaleRevision {
                    task_id: task_id.to_string(),
                });
            }
            if member.total_quote_paise != input.acknowledged_total_paise {
                return Err(DomainError::AcknowledgedTotalMismatch {
                    acknowledged_paise: input.acknowledged_total_paise,
                    expected_paise: member.total_quote_paise,
                });
            }

            member.state = MemberState::FarmerConfirmed;
            member.accepted_dispatch_share_paise = Some(member.dispatch_share_paise);
            member.accepted_total_paise = Some(member.total_quote_paise);
            member.consent_id = Some(input.consent_id.clone());
            member.updated_at = now;
            let updated_member = member.clone();

            let new_status = compute_batch_status(&batch.members);

            sqlx::query(
                r#"
                UPDATE batch_members
                SET state = ?1,
                    accepted_dispatch_share_paise = ?2,
                    accepted_total_paise = ?3,
                    consent_id = ?4,
                    updated_at = ?5
                WHERE batch_id = ?6 AND task_id = ?7
                "#,
            )
            .bind(updated_member.state.as_str())
            .bind(updated_member.accepted_dispatch_share_paise)
            .bind(updated_member.accepted_total_paise)
            .bind(&updated_member.consent_id)
            .bind(now.to_rfc3339())
            .bind(batch_id.to_string())
            .bind(task_id)
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            sqlx::query(
                r#"
                UPDATE route_batches
                SET status = ?1, row_version = row_version + 1, updated_at = ?2
                WHERE batch_id = ?3
                "#,
            )
            .bind(new_status.as_str())
            .bind(now.to_rfc3339())
            .bind(batch_id.to_string())
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            insert_audit_conn(
                &mut conn,
                "ROUTE_BATCH",
                &batch_id.to_string(),
                "FARMER",
                &input.farmer_id,
                "batch.member_confirmed",
                &serde_json::json!({
                    "task_id": task_id,
                    "consent_id": input.consent_id,
                    "accepted_dispatch_share_paise": updated_member.accepted_dispatch_share_paise,
                    "accepted_total_paise": updated_member.accepted_total_paise
                }),
                now,
            )
            .await?;

            Ok(updated_member)
        }
        .await;

        match result {
            Ok(m) => {
                sqlx::query("COMMIT")
                    .execute(&mut *conn)
                    .await
                    .map_err(|e| DomainError::Storage(e.to_string()))?;
                Ok(m)
            }
            Err(err) => {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                Err(err)
            }
        }
    }

    /// Provider per-order acceptance that atomically claims the machine interval
    /// `[scheduled_start - travel - setup, scheduled_end)` in `machine_claims`.
    /// Concurrent overlapping claims on the same asset are serialized via `BEGIN IMMEDIATE`
    /// and conflicting racers receive `DomainError::SlotConflict`.
    pub async fn accept_member_order(
        &self,
        batch_id: Uuid,
        task_id: &str,
        provider_id: &str,
        now: DateTime<Utc>,
    ) -> DomainResult<(BatchMember, MachineClaimRecord)> {
        let mut conn = self
            .pool
            .acquire()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        sqlx::query("BEGIN IMMEDIATE")
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        let result = async {
            let mut batch = load_route_batch_conn(&mut conn, batch_id).await?;
            if batch.provider_id != provider_id {
                return Err(DomainError::Forbidden(format!(
                    "provider '{provider_id}' does not own batch '{batch_id}'"
                )));
            }

            let member = batch
                .members
                .iter_mut()
                .find(|m| m.task_id == task_id)
                .ok_or_else(|| {
                    DomainError::NotFound(format!(
                        "task '{task_id}' not found in batch '{batch_id}'"
                    ))
                })?;

            if member.state != MemberState::FarmerConfirmed {
                return Err(DomainError::InvalidStateTransition {
                    task_id: task_id.to_string(),
                    from: member.state.as_str().to_string(),
                    to: MemberState::ProviderAccepted.as_str().to_string(),
                });
            }

            let occupied_start_raw = member.scheduled_start
                - Duration::minutes(member.travel_minutes_from_prev + member.setup_buffer_minutes);
            let occupied_start = if occupied_start_raw < batch.shift_start {
                batch.shift_start
            } else {
                occupied_start_raw
            };
            let occupied_end = member.scheduled_end;

            let conflict: i64 = sqlx::query_scalar(
                r#"
                SELECT COUNT(1) FROM machine_claims
                WHERE machine_id = ?1
                  AND state IN ('HELD', 'CONFIRMED', 'IN_SERVICE', 'MAINTENANCE')
                  AND start_ts < ?3
                  AND ?2 < end_ts
                "#,
            )
            .bind(&batch.asset_id)
            .bind(occupied_start.to_rfc3339())
            .bind(occupied_end.to_rfc3339())
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            if conflict > 0 {
                return Err(DomainError::SlotConflict {
                    detail: format!(
                        "asset '{}' already has an active overlapping interval claim for [{}..{})",
                        batch.asset_id,
                        occupied_start.to_rfc3339(),
                        occupied_end.to_rfc3339()
                    ),
                });
            }

            let claim_id = Uuid::new_v4();
            sqlx::query(
                r#"
                INSERT INTO machine_claims (
                    claim_id, machine_id, batch_id, task_id, start_ts, end_ts,
                    state, expires_at, row_version, created_at
                )
                VALUES (?1, ?2, ?3, ?4, ?5, ?6, 'CONFIRMED', NULL, 1, ?7)
                "#,
            )
            .bind(claim_id.to_string())
            .bind(&batch.asset_id)
            .bind(batch_id.to_string())
            .bind(task_id)
            .bind(occupied_start.to_rfc3339())
            .bind(occupied_end.to_rfc3339())
            .bind(now.to_rfc3339())
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            member.state = MemberState::ProviderAccepted;
            member.updated_at = now;
            let updated_member = member.clone();

            let new_status = compute_batch_status(&batch.members);

            sqlx::query(
                r#"
                UPDATE batch_members
                SET state = 'PROVIDER_ACCEPTED', updated_at = ?1
                WHERE batch_id = ?2 AND task_id = ?3
                "#,
            )
            .bind(now.to_rfc3339())
            .bind(batch_id.to_string())
            .bind(task_id)
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            sqlx::query(
                r#"
                UPDATE route_batches
                SET status = ?1, row_version = row_version + 1, updated_at = ?2
                WHERE batch_id = ?3
                "#,
            )
            .bind(new_status.as_str())
            .bind(now.to_rfc3339())
            .bind(batch_id.to_string())
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            insert_audit_conn(
                &mut conn,
                "ROUTE_BATCH",
                &batch_id.to_string(),
                "PROVIDER",
                provider_id,
                "batch.member_provider_accepted",
                &serde_json::json!({
                    "task_id": task_id,
                    "claim_id": claim_id,
                    "asset_id": batch.asset_id,
                    "occupied_start": occupied_start,
                    "occupied_end": occupied_end
                }),
                now,
            )
            .await?;

            Ok((
                updated_member,
                MachineClaimRecord {
                    claim_id,
                    machine_id: batch.asset_id,
                    batch_id: Some(batch_id),
                    task_id: Some(task_id.to_string()),
                    start_ts: occupied_start,
                    end_ts: occupied_end,
                    state: "CONFIRMED".to_string(),
                },
            ))
        }
        .await;

        match result {
            Ok(res) => {
                sqlx::query("COMMIT")
                    .execute(&mut *conn)
                    .await
                    .map_err(|e| DomainError::Storage(e.to_string()))?;
                Ok(res)
            }
            Err(err) => {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                Err(err)
            }
        }
    }

    /// Withdraws a member, releases any active claim for that task, reprices ONLY unconfirmed
    /// members, preserves confirmed members' accepted prices, and records an audit event.
    pub async fn withdraw_member(
        &self,
        batch_id: Uuid,
        task_id: &str,
        actor_role: &str,
        actor_id: &str,
        now: DateTime<Utc>,
    ) -> DomainResult<(RouteBatch, RepriceOutcome)> {
        let mut conn = self
            .pool
            .acquire()
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        sqlx::query("BEGIN IMMEDIATE")
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

        let result = async {
            let mut batch = load_route_batch_conn(&mut conn, batch_id).await?;
            let outcome = reprice_after_withdrawal(&mut batch, task_id, now)?;

            // Release any active claim belonging to the withdrawn task.
            sqlx::query(
                r#"
                UPDATE machine_claims
                SET state = 'RELEASED', row_version = row_version + 1
                WHERE batch_id = ?1 AND task_id = ?2
                  AND state IN ('HELD', 'CONFIRMED')
                "#,
            )
            .bind(batch_id.to_string())
            .bind(task_id)
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            // Persist updated batch_members rows.
            for m in &batch.members {
                sqlx::query(
                    r#"
                    UPDATE batch_members
                    SET state = ?1,
                        dispatch_share_paise = ?2,
                        total_quote_paise = ?3,
                        quote_revision = ?4,
                        terms_hash = ?5,
                        updated_at = ?6
                    WHERE batch_id = ?7 AND task_id = ?8
                    "#,
                )
                .bind(m.state.as_str())
                .bind(m.dispatch_share_paise)
                .bind(m.total_quote_paise)
                .bind(m.quote_revision)
                .bind(&m.terms_hash)
                .bind(m.updated_at.to_rfc3339())
                .bind(batch_id.to_string())
                .bind(&m.task_id)
                .execute(&mut *conn)
                .await
                .map_err(|e| DomainError::Storage(e.to_string()))?;
            }

            // Persist new dispatch_allocations revision.
            let next_alloc_rev: i64 = sqlx::query_scalar(
                r#"
                SELECT COALESCE(MAX(allocation_revision), 0) + 1
                FROM dispatch_allocations
                WHERE batch_id = ?1
                "#,
            )
            .bind(batch_id.to_string())
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            for alloc in &outcome.updated_allocations {
                sqlx::query(
                    r#"
                    INSERT INTO dispatch_allocations (
                        allocation_id, batch_id, task_id, allocation_revision, allocation_mode,
                        weight, allocated_paise, price_protected, created_at
                    )
                    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                    "#,
                )
                .bind(Uuid::new_v4().to_string())
                .bind(batch_id.to_string())
                .bind(&alloc.task_id)
                .bind(next_alloc_rev)
                .bind(batch.allocation_mode.as_str())
                .bind(alloc.weight)
                .bind(alloc.allocated_paise)
                .bind(i64::from(alloc.price_protected))
                .bind(now.to_rfc3339())
                .execute(&mut *conn)
                .await
                .map_err(|e| DomainError::Storage(e.to_string()))?;
            }

            sqlx::query(
                r#"
                UPDATE route_batches
                SET status = ?1,
                    protected_confirmed_shortfall_paise = ?2,
                    row_version = ?3,
                    updated_at = ?4
                WHERE batch_id = ?5
                "#,
            )
            .bind(batch.status.as_str())
            .bind(batch.protected_confirmed_shortfall_paise)
            .bind(batch.row_version)
            .bind(batch.updated_at.to_rfc3339())
            .bind(batch_id.to_string())
            .execute(&mut *conn)
            .await
            .map_err(|e| DomainError::Storage(e.to_string()))?;

            insert_audit_conn(
                &mut conn,
                "ROUTE_BATCH",
                &batch_id.to_string(),
                actor_role,
                actor_id,
                "batch.member_withdrawn_repriced",
                &serde_json::to_value(&outcome).unwrap_or_default(),
                now,
            )
            .await?;

            Ok((batch, outcome))
        }
        .await;

        match result {
            Ok(res) => {
                sqlx::query("COMMIT")
                    .execute(&mut *conn)
                    .await
                    .map_err(|e| DomainError::Storage(e.to_string()))?;
                Ok(res)
            }
            Err(err) => {
                let _ = sqlx::query("ROLLBACK").execute(&mut *conn).await;
                Err(err)
            }
        }
    }

    pub async fn record_telemetry_event(&self, event: &UnitEconomicsEvent) -> DomainResult<()> {
        sqlx::query(
            r#"
            INSERT INTO unit_economics_events (
                event_id, cluster_id, category, is_batched, outcome, on_time_verified,
                ticket_paise, revenue_paise, ai_messaging_cost_paise, field_support_cost_paise,
                payment_cost_paise, cancellation_reserve_paise, operator_wage_paise,
                provider_net_earnings_paise, machine_minutes, predicted_travel_minutes,
                actual_travel_minutes, travel_idle_minutes, occurred_at
            )
            VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19
            )
            "#,
        )
        .bind(event.event_id.to_string())
        .bind(&event.cluster_id)
        .bind(event.category.as_str())
        .bind(i64::from(event.is_batched))
        .bind(event.outcome.as_str())
        .bind(event.on_time_verified.map(i64::from))
        .bind(event.ticket_paise)
        .bind(event.revenue_paise)
        .bind(event.ai_messaging_cost_paise)
        .bind(event.field_support_cost_paise)
        .bind(event.payment_cost_paise)
        .bind(event.cancellation_reserve_paise)
        .bind(event.operator_wage_paise)
        .bind(event.provider_net_earnings_paise)
        .bind(event.machine_minutes)
        .bind(event.predicted_travel_minutes)
        .bind(event.actual_travel_minutes)
        .bind(event.travel_idle_minutes)
        .bind(event.occurred_at.to_rfc3339())
        .execute(&self.pool)
        .await
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        Ok(())
    }

    pub async fn get_unit_economics_summary(
        &self,
        cluster_id: &str,
        fixed_overhead_paise: i64,
    ) -> DomainResult<ClusterUnitEconomicsSummary> {
        let rows = sqlx::query(
            r#"
            SELECT event_id, cluster_id, category, is_batched, outcome, on_time_verified,
                   ticket_paise, revenue_paise, ai_messaging_cost_paise, field_support_cost_paise,
                   payment_cost_paise, cancellation_reserve_paise, operator_wage_paise,
                   provider_net_earnings_paise, machine_minutes, predicted_travel_minutes,
                   actual_travel_minutes, travel_idle_minutes, occurred_at
            FROM unit_economics_events
            WHERE cluster_id = ?1
            ORDER BY occurred_at ASC
            "#,
        )
        .bind(cluster_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        let mut events = Vec::with_capacity(rows.len());
        for r in rows {
            let on_time: Option<i64> = r.get("on_time_verified");
            events.push(UnitEconomicsEvent {
                event_id: Uuid::parse_str(r.get("event_id"))
                    .map_err(|e| DomainError::Storage(e.to_string()))?,
                cluster_id: r.get("cluster_id"),
                category: ServiceCategory::parse(r.get("category"))?,
                is_batched: r.get::<i64, _>("is_batched") != 0,
                outcome: TelemetryOutcome::parse(r.get("outcome"))?,
                on_time_verified: on_time.map(|v| v != 0),
                ticket_paise: r.get("ticket_paise"),
                revenue_paise: r.get("revenue_paise"),
                ai_messaging_cost_paise: r.get("ai_messaging_cost_paise"),
                field_support_cost_paise: r.get("field_support_cost_paise"),
                payment_cost_paise: r.get("payment_cost_paise"),
                cancellation_reserve_paise: r.get("cancellation_reserve_paise"),
                operator_wage_paise: r.get("operator_wage_paise"),
                provider_net_earnings_paise: r.get("provider_net_earnings_paise"),
                machine_minutes: r.get("machine_minutes"),
                predicted_travel_minutes: r.get("predicted_travel_minutes"),
                actual_travel_minutes: r.get("actual_travel_minutes"),
                travel_idle_minutes: r.get("travel_idle_minutes"),
                occurred_at: parse_dt(r.get("occurred_at"))?,
            });
        }

        Ok(summarize_cluster_unit_economics(
            cluster_id,
            &events,
            fixed_overhead_paise,
        ))
    }

    pub async fn list_audit_events(&self, aggregate_id: &str) -> DomainResult<Vec<AuditEvent>> {
        let rows = sqlx::query(
            r#"
            SELECT audit_id, aggregate_type, aggregate_id, actor_role, actor_id,
                   action, details_json, occurred_at
            FROM audit_events
            WHERE aggregate_id = ?1
            ORDER BY occurred_at ASC
            "#,
        )
        .bind(aggregate_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| DomainError::Storage(e.to_string()))?;

        let mut events = Vec::with_capacity(rows.len());
        for r in rows {
            let details_str: String = r.get("details_json");
            events.push(AuditEvent {
                audit_id: Uuid::parse_str(r.get("audit_id"))
                    .map_err(|e| DomainError::Storage(e.to_string()))?,
                aggregate_type: r.get("aggregate_type"),
                aggregate_id: r.get("aggregate_id"),
                actor_role: r.get("actor_role"),
                actor_id: r.get("actor_id"),
                action: r.get("action"),
                details: serde_json::from_str(&details_str)
                    .map_err(|e| DomainError::Storage(e.to_string()))?,
                occurred_at: parse_dt(r.get("occurred_at"))?,
            });
        }
        Ok(events)
    }
}

async fn load_route_batch_conn(
    conn: &mut sqlx::SqliteConnection,
    batch_id: Uuid,
) -> DomainResult<RouteBatch> {
    let row = sqlx::query(
        r#"
        SELECT batch_id, cluster_id, provider_id, asset_id, operation, coarse_zone,
               allocation_mode, total_dispatch_paise, protected_confirmed_shortfall_paise,
               predicted_total_travel_minutes, shift_start, shift_end, status,
               row_version, created_at, updated_at
        FROM route_batches
        WHERE batch_id = ?1
        "#,
    )
    .bind(batch_id.to_string())
    .fetch_optional(&mut *conn)
    .await
    .map_err(|e| DomainError::Storage(e.to_string()))?
    .ok_or_else(|| DomainError::NotFound(format!("route batch '{batch_id}' not found")))?;

    let member_rows = sqlx::query(
        r#"
        SELECT task_id, sequence_index, farmer_id, farmer_name, farmer_phone,
               plot_location_exact, coarse_zone, farmer_opt_in, scheduled_start, scheduled_end,
               travel_minutes_from_prev, setup_buffer_minutes, duration_minutes,
               base_machine_amount_paise, operator_wage_paise, min_operator_wage_paise,
               platform_fee_paise, dispatch_share_paise, total_quote_paise,
               accepted_dispatch_share_paise, accepted_total_paise, weight,
               cancellation_terms, quote_revision, terms_hash, consent_id, state, updated_at
        FROM batch_members
        WHERE batch_id = ?1
        ORDER BY sequence_index ASC
        "#,
    )
    .bind(batch_id.to_string())
    .fetch_all(&mut *conn)
    .await
    .map_err(|e| DomainError::Storage(e.to_string()))?;

    let mut members = Vec::with_capacity(member_rows.len());
    for m in member_rows {
        members.push(BatchMember {
            task_id: m.get("task_id"),
            sequence_index: m.get::<i64, _>("sequence_index") as usize,
            farmer_id: m.get("farmer_id"),
            farmer_name: m.get("farmer_name"),
            farmer_phone: m.get("farmer_phone"),
            plot_location_exact: m.get("plot_location_exact"),
            coarse_zone: m.get("coarse_zone"),
            farmer_opt_in: m.get::<i64, _>("farmer_opt_in") != 0,
            scheduled_start: parse_dt(m.get("scheduled_start"))?,
            scheduled_end: parse_dt(m.get("scheduled_end"))?,
            travel_minutes_from_prev: m.get("travel_minutes_from_prev"),
            setup_buffer_minutes: m.get("setup_buffer_minutes"),
            duration_minutes: m.get("duration_minutes"),
            base_machine_amount_paise: m.get("base_machine_amount_paise"),
            operator_wage_paise: m.get("operator_wage_paise"),
            min_operator_wage_paise: m.get("min_operator_wage_paise"),
            platform_fee_paise: m.get("platform_fee_paise"),
            dispatch_share_paise: m.get("dispatch_share_paise"),
            total_quote_paise: m.get("total_quote_paise"),
            accepted_dispatch_share_paise: m.get("accepted_dispatch_share_paise"),
            accepted_total_paise: m.get("accepted_total_paise"),
            weight: m.get("weight"),
            cancellation_terms: m.get("cancellation_terms"),
            quote_revision: m.get("quote_revision"),
            terms_hash: m.get("terms_hash"),
            consent_id: m.get("consent_id"),
            state: MemberState::parse(m.get("state"))?,
            updated_at: parse_dt(m.get("updated_at"))?,
        });
    }

    let alloc_rows = sqlx::query(
        r#"
        SELECT task_id, weight, allocated_paise, price_protected
        FROM dispatch_allocations
        WHERE batch_id = ?1
          AND allocation_revision = (
              SELECT MAX(allocation_revision) FROM dispatch_allocations WHERE batch_id = ?1
          )
        ORDER BY task_id ASC
        "#,
    )
    .bind(batch_id.to_string())
    .fetch_all(&mut *conn)
    .await
    .map_err(|e| DomainError::Storage(e.to_string()))?;

    let mut allocations = Vec::with_capacity(alloc_rows.len());
    for a in alloc_rows {
        allocations.push(DispatchAllocation {
            task_id: a.get("task_id"),
            weight: a.get("weight"),
            allocated_paise: a.get("allocated_paise"),
            price_protected: a.get::<i64, _>("price_protected") != 0,
        });
    }

    Ok(RouteBatch {
        batch_id,
        cluster_id: row.get("cluster_id"),
        provider_id: row.get("provider_id"),
        asset_id: row.get("asset_id"),
        operation: row.get("operation"),
        coarse_zone: row.get("coarse_zone"),
        allocation_mode: AllocationMode::parse(row.get("allocation_mode"))?,
        total_dispatch_paise: row.get("total_dispatch_paise"),
        protected_confirmed_shortfall_paise: row.get("protected_confirmed_shortfall_paise"),
        predicted_total_travel_minutes: row.get("predicted_total_travel_minutes"),
        shift_start: parse_dt(row.get("shift_start"))?,
        shift_end: parse_dt(row.get("shift_end"))?,
        status: BatchStatus::parse(row.get("status"))?,
        row_version: row.get("row_version"),
        created_at: parse_dt(row.get("created_at"))?,
        updated_at: parse_dt(row.get("updated_at"))?,
        members,
        allocations,
    })
}

#[allow(clippy::too_many_arguments)]
async fn insert_audit_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
    aggregate_type: &str,
    aggregate_id: &str,
    actor_role: &str,
    actor_id: &str,
    action: &str,
    details: &serde_json::Value,
    now: DateTime<Utc>,
) -> DomainResult<()> {
    insert_audit_conn(
        tx,
        aggregate_type,
        aggregate_id,
        actor_role,
        actor_id,
        action,
        details,
        now,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn insert_audit_conn(
    conn: &mut sqlx::SqliteConnection,
    aggregate_type: &str,
    aggregate_id: &str,
    actor_role: &str,
    actor_id: &str,
    action: &str,
    details: &serde_json::Value,
    now: DateTime<Utc>,
) -> DomainResult<()> {
    sqlx::query(
        r#"
        INSERT INTO audit_events (
            audit_id, aggregate_type, aggregate_id, actor_role, actor_id,
            action, details_json, occurred_at
        )
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        "#,
    )
    .bind(Uuid::new_v4().to_string())
    .bind(aggregate_type)
    .bind(aggregate_id)
    .bind(actor_role)
    .bind(actor_id)
    .bind(action)
    .bind(details.to_string())
    .bind(now.to_rfc3339())
    .execute(&mut *conn)
    .await
    .map_err(|e| DomainError::Storage(e.to_string()))?;
    Ok(())
}

fn parse_dt(raw: String) -> DomainResult<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(&raw)
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|e| DomainError::Storage(format!("invalid timestamp '{raw}': {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;
    use khetraah_domain::BatchJobRequest;

    fn dt(hour: u32, min: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(2027, 1, 1, hour, min, 0).unwrap()
    }

    fn job(task_id: &str, farmer_id: &str, req_h: u32, latest_h: u32) -> BatchJobRequest {
        BatchJobRequest {
            task_id: task_id.to_string(),
            farmer_id: farmer_id.to_string(),
            farmer_name: format!("Farmer {farmer_id}"),
            farmer_phone: format!("+919900000{task_id}"),
            plot_location_exact: format!("18.85,73.88-{task_id}"),
            operation: "ROTAVATOR".to_string(),
            coarse_zone: "KHED_CELL_1".to_string(),
            farmer_opt_in: true,
            requested_start: dt(req_h, 0),
            latest_finish: dt(latest_h, 0),
            duration_minutes: 60,
            setup_buffer_minutes: 10,
            base_machine_amount_paise: 205_000,
            operator_wage_paise: 40_000,
            min_operator_wage_paise: 35_000,
            platform_fee_paise: 5_000,
            fee_deducted_from_wage: false,
            weight: 1,
            cancellation_terms: "Free before provider acceptance".to_string(),
        }
    }

    fn batch_req(jobs: Vec<BatchJobRequest>) -> BatchSolveRequest {
        BatchSolveRequest {
            cluster_id: "khed-pune".to_string(),
            provider_id: "provider_1".to_string(),
            asset_id: "tractor_asset_01".to_string(),
            operation: "ROTAVATOR".to_string(),
            coarse_zone: "KHED_CELL_1".to_string(),
            shift_start: dt(6, 0),
            shift_end: dt(18, 0),
            depot_travel_minutes: 15,
            default_inter_job_travel_minutes: 15,
            travel_legs: vec![],
            total_dispatch_paise: 45_000,
            allocation_mode: AllocationMode::Equal,
            existing_claims: vec![],
            jobs,
        }
    }

    #[tokio::test]
    async fn concurrent_route_batch_interval_claims_allow_only_one_winner() {
        let db_path = std::env::temp_dir().join(format!("khetraah_conc_{}.db", Uuid::new_v4()));
        let db_url = format!("sqlite://{}", db_path.display());
        let storage = Storage::connect(&db_url, 8).await.unwrap();
        let now = dt(5, 0);

        // Create 6 competing batches targeting the same asset and overlapping morning window.
        let mut batch_ids = Vec::new();
        for i in 0..6 {
            let task_id = format!("task_{i}");
            let farmer_id = format!("farmer_{i}");
            let batch = storage
                .create_route_batch(
                    batch_req(vec![job(&task_id, &farmer_id, 8, 12)]),
                    "provider_1",
                    now,
                )
                .await
                .unwrap();
            let member = &batch.members[0];
            storage
                .confirm_member_opt_in(
                    batch.batch_id,
                    &task_id,
                    MemberConfirmInput {
                        farmer_id,
                        expected_revision: member.quote_revision,
                        terms_hash: member.terms_hash.clone(),
                        acknowledged_total_paise: member.total_quote_paise,
                        consent_id: format!("consent_{i}"),
                    },
                    now,
                )
                .await
                .unwrap();
            batch_ids.push((batch.batch_id, task_id));
        }

        // Race all 6 provider accepts concurrently against the same asset interval.
        let mut handles = Vec::new();
        for (batch_id, task_id) in batch_ids {
            let st = storage.clone();
            handles.push(tokio::spawn(async move {
                st.accept_member_order(batch_id, &task_id, "provider_1", now)
                    .await
            }));
        }

        let mut successes = 0;
        let mut conflicts = 0;
        for h in handles {
            match h.await.unwrap() {
                Ok(_) => successes += 1,
                Err(DomainError::SlotConflict { .. }) => conflicts += 1,
                Err(other) => panic!("unexpected error: {other:?}"),
            }
        }

        assert_eq!(successes, 1, "strictly one overlapping claim must succeed");
        assert_eq!(conflicts, 5, "all other 5 racers must get SlotConflict");

        let _ = std::fs::remove_file(&db_path);
        let _ = std::fs::remove_file(format!("{}-wal", db_path.display()));
        let _ = std::fs::remove_file(format!("{}-shm", db_path.display()));
    }

    #[tokio::test]
    async fn withdrawal_audit_preserves_confirmed_price_and_reprices_unconfirmed() {
        let storage = Storage::connect_in_memory().await.unwrap();
        let now = dt(5, 0);

        let batch = storage
            .create_route_batch(
                batch_req(vec![
                    job("t1", "f1", 7, 12),
                    job("t2", "f2", 9, 14),
                    job("t3", "f3", 11, 16),
                ]),
                "provider_1",
                now,
            )
            .await
            .unwrap();

        let m1 = batch.members.iter().find(|m| m.task_id == "t1").unwrap();
        storage
            .confirm_member_opt_in(
                batch.batch_id,
                "t1",
                MemberConfirmInput {
                    farmer_id: "f1".to_string(),
                    expected_revision: m1.quote_revision,
                    terms_hash: m1.terms_hash.clone(),
                    acknowledged_total_paise: m1.total_quote_paise,
                    consent_id: "consent_f1".to_string(),
                },
                now,
            )
            .await
            .unwrap();

        // Withdraw t3; t1 is confirmed, t2 is unconfirmed.
        let (updated_batch, outcome) = storage
            .withdraw_member(batch.batch_id, "t3", "FARMER", "f3", now)
            .await
            .unwrap();

        assert_eq!(outcome.preserved_confirmed_tasks, vec!["t1"]);
        assert_eq!(outcome.repriced_unconfirmed_tasks, vec!["t2"]);
        assert_eq!(outcome.protected_confirmed_shortfall_paise, 7_500);

        // Reload from DB to prove persistence.
        let persisted = storage.get_route_batch(batch.batch_id).await.unwrap();
        assert_eq!(persisted.protected_confirmed_shortfall_paise, 7_500);

        let p1 = persisted
            .members
            .iter()
            .find(|m| m.task_id == "t1")
            .unwrap();
        assert_eq!(p1.dispatch_share_paise, 15_000);
        assert_eq!(p1.total_quote_paise, 225_000);
        assert_eq!(p1.accepted_total_paise, Some(225_000));

        let p2 = persisted
            .members
            .iter()
            .find(|m| m.task_id == "t2")
            .unwrap();
        assert_eq!(p2.dispatch_share_paise, 22_500);
        assert_eq!(p2.total_quote_paise, 232_500);
        assert_eq!(p2.quote_revision, 2);

        // Verify audit trail recorded withdrawal repricing.
        let audits = storage
            .list_audit_events(&batch.batch_id.to_string())
            .await
            .unwrap();
        assert!(audits
            .iter()
            .any(|a| a.action == "batch.member_withdrawn_repriced"));
        assert_eq!(updated_batch.row_version, persisted.row_version);
    }

    #[tokio::test]
    async fn mazdoor_feature_flag_blocked_until_machinery_contribution_positive() {
        let storage = Storage::connect_in_memory().await.unwrap();
        let now = dt(5, 0);

        // Attempt to enable Mazdoor with zero machinery contribution -> rejected.
        let err = storage
            .decide_cluster_flags(
                FeatureFlagDecision {
                    cluster_id: "khed-pune".to_string(),
                    yantra_enabled: true,
                    mazdoor_enabled: true,
                    mac08_batching_enabled: true,
                    kill_switch_reason: None,
                    actor_id: "ops_lead".to_string(),
                },
                now,
            )
            .await
            .unwrap_err();
        assert!(matches!(err, DomainError::CategoryGated { .. }));

        // Record positive Yantra machinery completion.
        storage
            .record_telemetry_event(&UnitEconomicsEvent {
                event_id: Uuid::new_v4(),
                cluster_id: "khed-pune".to_string(),
                category: ServiceCategory::Yantra,
                is_batched: true,
                outcome: TelemetryOutcome::Completed,
                on_time_verified: Some(true),
                ticket_paise: 320_000,
                revenue_paise: 12_800,
                ai_messaging_cost_paise: 800,
                field_support_cost_paise: 2_000,
                payment_cost_paise: 900,
                cancellation_reserve_paise: 700,
                operator_wage_paise: 50_000,
                provider_net_earnings_paise: 220_000,
                machine_minutes: 120,
                predicted_travel_minutes: 15,
                actual_travel_minutes: 15,
                travel_idle_minutes: 15,
                occurred_at: now,
            })
            .await
            .unwrap();

        // Now enabling Mazdoor succeeds.
        let flags = storage
            .decide_cluster_flags(
                FeatureFlagDecision {
                    cluster_id: "khed-pune".to_string(),
                    yantra_enabled: true,
                    mazdoor_enabled: true,
                    mac08_batching_enabled: true,
                    kill_switch_reason: None,
                    actor_id: "ops_lead".to_string(),
                },
                now,
            )
            .await
            .unwrap();
        assert!(flags.mazdoor_enabled);
    }
}
