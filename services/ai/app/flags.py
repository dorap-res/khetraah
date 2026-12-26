from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

VerticalSkill = Literal[
    "PLAN",
    "LABOUR",
    "MACHINE",
    "SOIL",
    "SEED",
    "STORAGE",
    "FINANCE",
    "SUPPORT",
    "UNKNOWN",
]
ChannelName = Literal["PWA", "TELEGRAM", "WHATSAPP", "ARATTAI"]


@dataclass(frozen=True)
class SaathiDeskReferral:
    desk_name: str
    support_path: str
    phone_hours: str
    notice_en: str
    notice_mr: str


# Static cluster-level deny flags mirroring crates/domain/src/flags.rs.
CLUSTER_ID = "khed-pune-mh-pilot-01"

DISABLED_VERTICALS: frozenset[str] = frozenset({"SEED", "STORAGE", "FINANCE"})
DISABLED_CHANNELS: frozenset[str] = frozenset({"WHATSAPP", "ARATTAI"})

VERTICAL_REFERRALS: dict[str, SaathiDeskReferral] = {
    "SEED": SaathiDeskReferral(
        desk_name="Saathi Desk (Khed FPO)",
        support_path="/support?topic=beej-referral",
        phone_hours="Mon–Sat, 08:00–19:00 IST",
        notice_en=(
            "Seed verification (Beej) is not available in the Khed local-supply pilot "
            "until authorized registry permissions sign. Contact Saathi Desk for official "
            "SATHI portal guidance."
        ),
        notice_mr=(
            "खेड स्थानिक पायलटमध्ये बियाणे पडताळणी (बीज) सध्या उपलब्ध नाही. "
            "अधिकृत SATHI पोर्टल मार्गदर्शनासाठी साथी डेस्कशी संपर्क साधा."
        ),
    ),
    "STORAGE": SaathiDeskReferral(
        desk_name="Saathi Desk (Khed FPO)",
        support_path="/support?topic=bhandar-referral",
        phone_hours="Mon–Sat, 08:00–19:00 IST",
        notice_en=(
            "Warehouse intake (Bhandar) is not available in the Khed local-supply pilot "
            "until registered WDRA partner agreements sign. Contact Saathi Desk for "
            "official storage referrals."
        ),
        notice_mr=(
            "खेड स्थानिक पायलटमध्ये गोदाम साठवणूक (भांडार) सध्या उपलब्ध नाही. "
            "अधिकृत गोदाम संदर्भासाठी साथी डेस्कशी संपर्क साधा."
        ),
    ),
    "FINANCE": SaathiDeskReferral(
        desk_name="Saathi Desk (Khed FPO)",
        support_path="/support?topic=finance-referral",
        phone_hours="Mon–Sat, 08:00–19:00 IST",
        notice_en=(
            "Pledge finance referrals are not available in the Khed local-supply pilot "
            "until regulated lender contracts and compliance approvals sign. Contact "
            "Saathi Desk for official lender contacts."
        ),
        notice_mr=(
            "खेड स्थानिक पायलटमध्ये तारण कर्ज संदर्भ सध्या उपलब्ध नाही. "
            "अधिकृत बँक/संस्था संपर्कासाठी साथी डेस्कशी संपर्क साधा."
        ),
    ),
}

CHANNEL_REFERRALS: dict[str, SaathiDeskReferral] = {
    "WHATSAPP": SaathiDeskReferral(
        desk_name="Saathi Desk (Khed FPO)",
        support_path="/support?topic=channel-whatsapp",
        phone_hours="Mon–Sat, 08:00–19:00 IST",
        notice_en=(
            "WhatsApp intake is hard-disabled in the Khed pilot pending written "
            "WhatsApp Business Solution Terms eligibility approval. Use PWA or Telegram."
        ),
        notice_mr=(
            "खेड पायलटमध्ये WhatsApp सध्या बंद आहे. कृपया KhetRaah PWA किंवा Telegram वापरा."
        ),
    ),
    "ARATTAI": SaathiDeskReferral(
        desk_name="Saathi Desk (Khed FPO)",
        support_path="/support?topic=channel-arattai",
        phone_hours="Mon–Sat, 08:00–19:00 IST",
        notice_en=(
            "Arattai intake is hard-disabled in the Khed pilot pending partner contract "
            "and 48-hour service window verification. Use PWA or Telegram."
        ),
        notice_mr=(
            "खेड पायलटमध्ये Arattai सध्या बंद आहे. कृपया KhetRaah PWA किंवा Telegram वापरा."
        ),
    ),
}
