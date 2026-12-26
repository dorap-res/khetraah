use chrono::{DateTime, Utc};
use khetraah_contracts::{
    AuditEntry, ChannelId, FpoTicket, ProvenanceEnvelope, ServiceVertical, TicketStatus,
};
use std::collections::BTreeMap;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum FpoDeskError {
    #[error("ticket not found: {0}")]
    TicketNotFound(Uuid),
    #[error("actor_id must be non-empty")]
    EmptyActor,
    #[error("resolution_note must be non-empty when resolving a ticket")]
    EmptyResolutionNote,
    #[error("ticket {0} is already resolved")]
    AlreadyResolved(Uuid),
}

/// FPO Operations Desk manual fallback ticket queue with append-only audit trails.
#[derive(Debug, Default, Clone)]
pub struct FpoTicketQueue {
    tickets: BTreeMap<Uuid, FpoTicket>,
}

impl FpoTicketQueue {
    pub fn new() -> Self {
        Self::default()
    }

    #[allow(clippy::too_many_arguments)]
    pub fn create_ticket(
        &mut self,
        cluster_id: impl Into<String>,
        vertical: ServiceVertical,
        farmer_id: impl Into<String>,
        channel: ChannelId,
        summary: impl Into<String>,
        mut provenance: ProvenanceEnvelope,
        now: DateTime<Utc>,
    ) -> FpoTicket {
        let id = Uuid::new_v4();
        provenance.ticket_id = Some(id);
        let status_label = format!("Open · manual fallback ({})", provenance.source_status);
        let ticket = FpoTicket {
            id,
            cluster_id: cluster_id.into(),
            vertical,
            farmer_id: farmer_id.into(),
            channel,
            summary: summary.into(),
            status: TicketStatus::Open,
            status_label,
            assigned_to: None,
            resolution_note: None,
            provenance,
            created_at: now,
            updated_at: now,
            audit_trail: vec![AuditEntry {
                timestamp: now,
                actor_id: "system:fallback-router".to_string(),
                action: "TICKET_CREATED".to_string(),
                details: format!("Queued manual fallback ticket for {vertical}"),
            }],
        };
        self.tickets.insert(id, ticket.clone());
        ticket
    }

    pub fn list_tickets(&self) -> Vec<FpoTicket> {
        let mut items: Vec<FpoTicket> = self.tickets.values().cloned().collect();
        items.sort_by_key(|a| std::cmp::Reverse(a.created_at));
        items
    }

    pub fn get_ticket(&self, id: Uuid) -> Option<&FpoTicket> {
        self.tickets.get(&id)
    }

    pub fn assign_ticket(
        &mut self,
        id: Uuid,
        coordinator_id: impl Into<String>,
        actor_id: impl Into<String>,
        now: DateTime<Utc>,
    ) -> Result<FpoTicket, FpoDeskError> {
        let coordinator_id = coordinator_id.into();
        let actor_id = actor_id.into();
        if coordinator_id.trim().is_empty() || actor_id.trim().is_empty() {
            return Err(FpoDeskError::EmptyActor);
        }

        let ticket = self
            .tickets
            .get_mut(&id)
            .ok_or(FpoDeskError::TicketNotFound(id))?;
        if ticket.status == TicketStatus::Resolved {
            return Err(FpoDeskError::AlreadyResolved(id));
        }

        ticket.assigned_to = Some(coordinator_id.clone());
        ticket.status = TicketStatus::Assigned;
        ticket.status_label = format!("Assigned to {coordinator_id} · awaiting manual action");
        ticket.updated_at = now;
        ticket.audit_trail.push(AuditEntry {
            timestamp: now,
            actor_id,
            action: "TICKET_ASSIGNED".to_string(),
            details: format!("Assigned to FPO coordinator '{coordinator_id}'"),
        });
        Ok(ticket.clone())
    }

    pub fn resolve_ticket(
        &mut self,
        id: Uuid,
        actor_id: impl Into<String>,
        resolution_note: impl Into<String>,
        outcome_label: impl Into<String>,
        now: DateTime<Utc>,
    ) -> Result<FpoTicket, FpoDeskError> {
        let actor_id = actor_id.into();
        let resolution_note = resolution_note.into();
        let outcome_label = outcome_label.into();

        if actor_id.trim().is_empty() {
            return Err(FpoDeskError::EmptyActor);
        }
        if resolution_note.trim().is_empty() {
            return Err(FpoDeskError::EmptyResolutionNote);
        }

        let ticket = self
            .tickets
            .get_mut(&id)
            .ok_or(FpoDeskError::TicketNotFound(id))?;
        if ticket.status == TicketStatus::Resolved {
            return Err(FpoDeskError::AlreadyResolved(id));
        }

        ticket.status = TicketStatus::Resolved;
        ticket.status_label = if outcome_label.trim().is_empty() {
            "Resolved · FPO manual workflow completed".to_string()
        } else {
            outcome_label
        };
        ticket.resolution_note = Some(resolution_note.clone());
        ticket.updated_at = now;
        ticket.audit_trail.push(AuditEntry {
            timestamp: now,
            actor_id,
            action: "TICKET_RESOLVED".to_string(),
            details: resolution_note,
        });
        Ok(ticket.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use khetraah_contracts::{ConnectorId, ConnectorMode};

    #[test]
    fn ticket_lifecycle_preserves_append_only_audit_trail() {
        let mut desk = FpoTicketQueue::new();
        let now = Utc::now();
        let prov = ProvenanceEnvelope {
            connector: ConnectorId::SathiSeed,
            mode: ConnectorMode::ManualFallback,
            source_status: "SOURCE_UNAVAILABLE".to_string(),
            plain_language_status: "Official SATHI seed registry is not connected.".to_string(),
            verified_badge: false,
            verification_label: "Not verified · source unavailable".to_string(),
            source_name: "SATHI Seed Trace (Not connected)".to_string(),
            freshness_timestamp: now,
            next_manual_action:
                "FPO coordinator verifies dealer invoice and official portal manually.".to_string(),
            ticket_id: None,
        };

        let created = desk.create_ticket(
            "khed-pune-mh",
            ServiceVertical::BeejSeed,
            "farmer_a",
            ChannelId::Pwa,
            "Seed lot SB-4421 manual check",
            prov,
            now,
        );
        assert_eq!(created.status, TicketStatus::Open);
        assert_eq!(created.audit_trail.len(), 1);

        let assigned = desk
            .assign_ticket(created.id, "fpo_coord_asha", "fpo_lead", now)
            .unwrap();
        assert_eq!(assigned.status, TicketStatus::Assigned);
        assert_eq!(assigned.assigned_to.as_deref(), Some("fpo_coord_asha"));
        assert_eq!(assigned.audit_trail.len(), 2);

        let resolved = desk
            .resolve_ticket(
                created.id,
                "fpo_coord_asha",
                "Checked dealer invoice and guided farmer to state seed authority.",
                "Resolved · official manual referral shared",
                now,
            )
            .unwrap();
        assert_eq!(resolved.status, TicketStatus::Resolved);
        assert_eq!(resolved.audit_trail.len(), 3);
        assert_eq!(resolved.audit_trail[0].action, "TICKET_CREATED");
        assert_eq!(resolved.audit_trail[1].action, "TICKET_ASSIGNED");
        assert_eq!(resolved.audit_trail[2].action, "TICKET_RESOLVED");
    }
}
