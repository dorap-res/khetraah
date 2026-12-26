"""Strict speaker-and-village holdout splitter and leakage auditor.

Enforces Constraint 3 (`KhetRaah_Engineering_Buildbook_v2.0.md:L492`):
Hold out evaluation splits strictly by speaker and village so random turn leakage
does not inflate accuracy scores.
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from dataclasses import dataclass

from services.ai.models.interpretation import EvalUtterance, HoldoutSplit


@dataclass(frozen=True)
class LeakageAuditResult:
    passed: bool
    leaked_speakers: dict[str, list[str]]
    leaked_villages: dict[str, list[str]]


def assign_holdout_splits(
    utterances: list[EvalUtterance],
    *,
    train_ratio: float = 0.6,
    dev_ratio: float = 0.2,
    seed: str = "khetraah-v2",
) -> list[EvalUtterance]:
    """Deterministically assign train/dev/test splits grouped strictly by village & speaker.

    Because speakers belong to villages, assigning at the village level (or connected
    component of village+speaker) guarantees zero speaker overlap AND zero village overlap
    across splits.
    """
    if not (0.0 < train_ratio < 1.0 and 0.0 <= dev_ratio < 1.0 and train_ratio + dev_ratio < 1.0):
        raise ValueError("train_ratio and dev_ratio must sum to less than 1.0")

    # Build connected components of (village_id, speaker_id) so even a speaker recorded
    # across two villages never leaks across splits.
    parent: dict[str, str] = {}

    def find(node: str) -> str:
        while parent[node] != node:
            parent[node] = parent[parent[node]]
            node = parent[node]
        return node

    def union(a: str, b: str) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            if ra < rb:
                parent[rb] = ra
            else:
                parent[ra] = rb

    for u in utterances:
        v_node = f"v:{u.village_id}"
        s_node = f"s:{u.speaker_id}"
        parent.setdefault(v_node, v_node)
        parent.setdefault(s_node, s_node)
        union(v_node, s_node)

    group_sizes: dict[str, int] = defaultdict(int)
    for u in utterances:
        root = find(f"v:{u.village_id}")
        group_sizes[root] += 1

    # Sort groups deterministically by salted hash for balanced reproducible splits
    ordered_groups = sorted(
        group_sizes.keys(),
        key=lambda g: hashlib.sha256(f"{seed}:{g}".encode()).hexdigest(),
    )

    total = len(utterances)
    target_train = total * train_ratio
    target_dev = total * dev_ratio

    group_split: dict[str, HoldoutSplit] = {}
    acc_train = 0
    acc_dev = 0

    for idx, group in enumerate(ordered_groups):
        size = group_sizes[group]
        remaining_groups = len(ordered_groups) - idx
        # Ensure at least one group lands in test when >=3 groups exist
        if (
            len(ordered_groups) >= 3
            and remaining_groups == 1
            and "test" not in group_split.values()
        ):
            group_split[group] = "test"
        elif acc_train < target_train and (
            len(ordered_groups) < 3 or remaining_groups > 2
        ):
            group_split[group] = "train"
            acc_train += size
        elif acc_dev < target_dev and (len(ordered_groups) < 2 or remaining_groups > 1):
            group_split[group] = "dev"
            acc_dev += size
        else:
            group_split[group] = "test"

    return [
        u.model_copy(update={"holdout_split": group_split[find(f"v:{u.village_id}")]})
        for u in utterances
    ]


def verify_no_speaker_or_village_leakage(utterances: list[EvalUtterance]) -> LeakageAuditResult:
    """Audit that no speaker_id and no village_id appears in more than one holdout_split."""
    speaker_splits: dict[str, set[str]] = defaultdict(set)
    village_splits: dict[str, set[str]] = defaultdict(set)

    for u in utterances:
        speaker_splits[u.speaker_id].add(u.holdout_split)
        village_splits[u.village_id].add(u.holdout_split)

    leaked_speakers = {
        spk: sorted(splits) for spk, splits in speaker_splits.items() if len(splits) > 1
    }
    leaked_villages = {
        vil: sorted(splits) for vil, splits in village_splits.items() if len(splits) > 1
    }

    return LeakageAuditResult(
        passed=len(leaked_speakers) == 0 and len(leaked_villages) == 0,
        leaked_speakers=leaked_speakers,
        leaked_villages=leaked_villages,
    )
