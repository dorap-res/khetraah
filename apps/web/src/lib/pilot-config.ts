export type Lang = "en" | "mr";

export interface MachineryProviderDto {
  id: string;
  display_name: string;
  asset_id: string;
  operations: string[];
  village_cluster: string;
  hourly_rate_paise: number;
  transport_fee_paise: number;
  service_fee_paise: number;
  travel_buffer_minutes: number;
  contract_ref: string;
}

export interface CrewLeadDto {
  id: string;
  display_name: string;
  village_cluster: string;
  skills: string[];
  adult_worker_capacity: number;
  daily_wage_paise: number;
  transport_fee_paise: number;
  service_fee_paise: number;
  contract_ref: string;
}

export interface AgronomistDto {
  id: string;
  display_name: string;
  qualification: string;
  registration_ref: string;
  languages: string[];
}

export interface DisabledVerticalNotice {
  code: "BEEJ" | "BHANDAR" | "FINANCE";
  name_en: string;
  name_mr: string;
  notice_en: string;
  notice_mr: string;
  support_path: string;
  blocked_connector: string;
}

export const CLUSTER_ID = "khed-pune-mh-pilot-01";

export const PILOT_MACHINERY_PROVIDERS: MachineryProviderDto[] = [
  {
    id: "machine_khed_01",
    display_name: "Sahyadri Local CHC (Khed)",
    asset_id: "asset_rotavator_01",
    operations: ["ROTAVATOR", "PLOUGHING"],
    village_cluster: "Khed-East",
    hourly_rate_paise: 102500,
    transport_fee_paise: 30000,
    service_fee_paise: 5000,
    travel_buffer_minutes: 30,
    contract_ref: "FPO-KHED-MAC-2026-001",
  },
  {
    id: "machine_khed_02",
    display_name: "Bhima Tractor & Implements",
    asset_id: "asset_rotavator_02",
    operations: ["ROTAVATOR", "SEED_DRILL"],
    village_cluster: "Khed-North",
    hourly_rate_paise: 117500,
    transport_fee_paise: 30000,
    service_fee_paise: 5000,
    travel_buffer_minutes: 30,
    contract_ref: "FPO-KHED-MAC-2026-002",
  },
  {
    id: "machine_khed_03",
    display_name: "Khed Gramin Yantra Kendra",
    asset_id: "asset_cultivator_03",
    operations: ["ROTAVATOR", "CULTIVATOR"],
    village_cluster: "Khed-South",
    hourly_rate_paise: 110000,
    transport_fee_paise: 25000,
    service_fee_paise: 5000,
    travel_buffer_minutes: 30,
    contract_ref: "FPO-KHED-MAC-2026-003",
  },
];

export const PILOT_CREW_LEADS: CrewLeadDto[] = [
  {
    id: "crew_khed_01",
    display_name: "Rajgurunagar Krishi Shramik Gat",
    village_cluster: "Khed-East",
    skills: ["MANUAL_CLEANUP", "WEEDING", "HARVEST"],
    adult_worker_capacity: 6,
    daily_wage_paise: 50000,
    transport_fee_paise: 20000,
    service_fee_paise: 4000,
    contract_ref: "FPO-KHED-LAB-2026-001",
  },
  {
    id: "crew_khed_02",
    display_name: "Chakan Shetkari Mazdoor Sangh",
    village_cluster: "Khed-North",
    skills: ["MANUAL_CLEANUP", "PLANTING", "WEEDING"],
    adult_worker_capacity: 8,
    daily_wage_paise: 52000,
    transport_fee_paise: 22000,
    service_fee_paise: 4000,
    contract_ref: "FPO-KHED-LAB-2026-002",
  },
  {
    id: "crew_khed_03",
    display_name: "Pabal Mahila Krishi Gat",
    village_cluster: "Khed-South",
    skills: ["WEEDING", "MANUAL_CLEANUP", "SORTING"],
    adult_worker_capacity: 5,
    daily_wage_paise: 48000,
    transport_fee_paise: 18000,
    service_fee_paise: 4000,
    contract_ref: "FPO-KHED-LAB-2026-003",
  },
];

export const PILOT_AGRONOMISTS: AgronomistDto[] = [
  {
    id: "agro_khed_01",
    display_name: "Dr. Meera Kulkarni (M.Sc. Agronomy)",
    qualification: "M.Sc. Soil Science & Agricultural Chemistry",
    registration_ref: "FPO-KHED-AGRO-2026-001",
    languages: ["mr-IN", "hi-IN", "en-IN"],
  },
];

export const HARD_DISABLED_VERTICALS: DisabledVerticalNotice[] = [
  {
    code: "BEEJ",
    name_en: "Beej · Seed verification",
    name_mr: "बीज · बियाणे पडताळणी",
    notice_en:
      "Hard-disabled in the Khed local-supply pilot until written SATHI / registry API permissions sign. No partial or simulated seed verification is shown.",
    notice_mr:
      "अधिकृत SATHI परवानगी मिळेपर्यंत खेड पायलटमध्ये बियाणे पडताळणी (बीज) बंद आहे. अधिकृत मार्गदर्शनासाठी साथी डेस्कशी संपर्क साधा.",
    support_path: "/support?topic=beej-referral",
    blocked_connector: "SATHI / producer registry",
  },
  {
    code: "BHANDAR",
    name_en: "Bhandar · Warehouse storage",
    name_mr: "भांडार · गोदाम साठवणूक",
    notice_en:
      "Hard-disabled in the Khed local-supply pilot until registered WDRA warehouse partner agreements sign. No simulated intake or receipt workflow is exposed.",
    notice_mr:
      "नोंदणीकृत WDRA गोदाम करार होईपर्यंत खेड पायलटमध्ये गोदाम साठवणूक (भांडार) बंद आहे. अधिकृत संदर्भासाठी साथी डेस्कशी संपर्क साधा.",
    support_path: "/support?topic=bhandar-referral",
    blocked_connector: "WDRA / e-NWR repository",
  },
  {
    code: "FINANCE",
    name_en: "Finance · Pledge loan referrals",
    name_mr: "कर्ज · तारण कर्ज संदर्भ",
    notice_en:
      "Hard-disabled in the Khed local-supply pilot until RBI-regulated lender contracts and compliance approvals sign. No offers or referrals are created.",
    notice_mr:
      "नियंत्रित बँक/संस्था करार व कायदेशीर मंजुरी मिळेपर्यंत खेड पायलटमध्ये तारण कर्ज संदर्भ बंद आहे. अधिकृत संपर्कासाठी साथी डेस्कशी संपर्क साधा.",
    support_path: "/support?topic=finance-referral",
    blocked_connector: "Regulated lending entity (RE)",
  },
];

export function formatInrFromPaise(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}
