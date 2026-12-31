// =============================================================================
// FULCRUM-INDIA 3.0 — Central Taxonomy, Governance Constants & Enums
// Behavioral parity with legacy services/constants.py, roles.py, schemes.py,
// scheme_rules.py, governance.py, account_lifecycle.py, external_contact.py
// =============================================================================

export const SOLE_ADMIN_EMAIL = "fulcrumindia1@gmail.com";
export const SOLE_ADMIN_DEFAULT_UUID = "616304b5-aef5-4cd0-88be-2fda7ddf7f88";
export const ADMIN_MASKED_NAME = "Fulcrum Support";

export const VALID_ROLES = ["aspirant", "guide", "sme", "admin"] as const;
export type UserRole = (typeof VALID_ROLES)[number];

export const VALID_GRANTABLE_ROLES = ["aspirant", "guide", "sme"] as const;
export type GrantableRole = (typeof VALID_GRANTABLE_ROLES)[number];

export const VALID_ROLE_STATUSES = ["active", "pending_nda", "suspended", "revoked"] as const;
export type RoleGrantStatus = (typeof VALID_ROLE_STATUSES)[number];

export const VALID_ACCOUNT_STATUSES = [
  "ACTIVE",
  "TEMPORARILY_SUSPENDED",
  "ARCHIVED",
  "PENDING_DELETION",
] as const;
export type AccountStatus = (typeof VALID_ACCOUNT_STATUSES)[number];

export const VALID_LIFECYCLE_ACTIONS = [
  "SUSPEND",
  "RESUME",
  "ARCHIVE",
  "RESTORE",
  "REQUEST_DELETION",
  "CANCEL_DELETION",
  "APPLY_LEGAL_HOLD",
  "RELEASE_LEGAL_HOLD",
] as const;
export type LifecycleAction = (typeof VALID_LIFECYCLE_ACTIONS)[number];

export const HELP_REQUEST_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_ON_ASPIRANT",
  "WAITING_ON_GUIDE_SME",
  "ACTION_REQUIRED",
  "REPLIED",
  "RESOLVED",
  "ESCALATED",
  "PENDING_ADMIN",
  "DIRECTIVE_ISSUED",
] as const;
export type HelpRequestStatus = (typeof HELP_REQUEST_STATUSES)[number];

export const ACTIVE_TICKET_STATUSES = [
  "OPEN",
  "IN_PROGRESS",
  "WAITING_ON_ASPIRANT",
  "WAITING_ON_GUIDE_SME",
] as const;

export const REQUEST_PRIORITIES = ["LOW", "MEDIUM", "HIGH", "URGENT"] as const;
export type RequestPriority = (typeof REQUEST_PRIORITIES)[number];

export const COMPLAINT_REASONS = [
  "inactivity",
  "poor_communication",
  "conflict_of_interest",
  "professional_conduct",
  "other",
] as const;
export type ComplaintReason = (typeof COMPLAINT_REASONS)[number];

export const COMPLAINT_STATUSES = ["PENDING", "UNDER_REVIEW", "RESOLVED", "DISMISSED"] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export const SCHEME_APPLICATION_STAGES = [
  "Recommended",
  "Preparing DPR / Documents",
  "Applied on Portal",
  "Sanctioned / Funded",
  "Rejected / Not Pursuing",
] as const;
export type SchemeApplicationStage = (typeof SCHEME_APPLICATION_STAGES)[number];

export const STORAGE_BUCKETS = {
  ASPIRANT_PHOTOS: "aspirant-profile-photos",
  PROFESSIONAL_HEADSHOTS: "professional-headshots",
} as const;

export const PHOTO_CONSTRAINTS = {
  MAX_RAW_UPLOAD_BYTES: 5 * 1024 * 1024, // 5 MB
  MAX_STORED_BYTES: 150 * 1024, // 150 KB
  TARGET_DIMENSION: 320,
  MIN_DIMENSION: 120,
  MAX_DIMENSION: 8000,
  ASPIRANT_SIGNED_URL_TTL: 300, // 5 min
  PROFESSIONAL_SIGNED_URL_TTL: 900, // 15 min
  ALLOWED_MIME_TYPES: ["image/jpeg", "image/png", "image/webp"] as const,
};

// ── 1. INDUSTRY SECTORS ──
export const MASTER_SECTORS = [
  "Food Processing & Agribusiness",
  "Agriculture & Allied",
  "Manufacturing & Engineering",
  "Technology & SaaS",
  "DeepTech, AI & Hardware",
  "Healthcare & MedTech",
  "GreenTech, Clean Energy & EV",
  "Textiles, Apparel & Handloom",
  "Fintech & Financial Services",
  "Consumer Goods, Retail & D2C",
  "Biotech & Life Sciences",
  "Logistics, Supply Chain & Mobility",
  "Education & EdTech",
  "Tourism, Hospitality & Services",
  "Cross-Sector / All Sectors",
  "Other / Not Listed (Specify)",
] as const;

// ── 2. VENTURE DEVELOPMENT STAGES ──
export const MASTER_STAGES = [
  "Ideation / R&D",
  "Pre-Seed / Seed",
  "Pre-Series A / Series A",
  "Growth / Debt Scaling",
  "All Stages / Stage-Agnostic",
  "Other / Multi-Stage (Specify)",
] as const;

export const STAGE_DESCRIPTIONS: Record<string, string> = {
  "Ideation / R&D": "Concept stage, R&D validation, or lab prototype (Pre-revenue).",
  "Pre-Seed / Seed": "Working MVP or early customer traction with annual revenue under Rs.50 Lakh.",
  "Pre-Series A / Series A": "Proven product-market fit, scaling customer acquisition, institutional growth.",
  "Growth / Debt Scaling": "Established, profitable, or mature enterprise seeking expansion capital.",
  "All Stages / Stage-Agnostic": "Scheme or grant is accessible to ventures at any stage of development.",
  "Other / Multi-Stage (Specify)": "Venture stage spans multiple maturity phases or unique structuring.",
};

// ── 3. TAMIL NADU DISTRICTS (All 38 Revenue Districts + Out-of-State) ──
export const MASTER_DISTRICTS_TN = [
  "Ariyalur", "Chengalpattu", "Chennai", "Coimbatore", "Cuddalore",
  "Dharmapuri", "Dindigul", "Erode", "Kallakurichi", "Kanchipuram",
  "Kanyakumari", "Karur", "Krishnagiri", "Madurai", "Mayiladuthurai",
  "Nagapattinam", "Namakkal", "Nilgiris", "Perambalur", "Pudukkottai",
  "Ramanathapuram", "Ranipet", "Salem", "Sivaganga", "Tenkasi",
  "Thanjavur", "Theni", "Thoothukudi", "Tiruchirappalli", "Tirunelveli",
  "Tirupathur", "Tiruppur", "Tiruvallur", "Tiruvannamalai", "Tiruvarur",
  "Vellore", "Viluppuram", "Virudhunagar",
  "Other District / Non-TN (Specify)",
] as const;

// ── 4. BUSINESS & ENTERPRISE STRUCTURES ──
export const MASTER_BUSINESS_TYPES = [
  "Manufacturing",
  "Services",
  "Trading / Retail Distribution",
  "Tech / Digital Product",
  "Agri & Processing",
  "Other / Hybrid (Specify)",
] as const;

// ── 5. SOCIAL & AFFIRMATIVE CATEGORIES ──
export const MASTER_SOCIAL_CATEGORIES = [
  "General",
  "OBC",
  "MBC / DNC",
  "SC",
  "ST",
  "Minority",
  "Other / Prefer Not to Disclose",
] as const;

// ── 6. GENDER IDENTITY ──
export const MASTER_GENDERS = [
  "Male",
  "Female",
  "Transgender / Non-Binary",
  "Other / Prefer Not to Say",
] as const;

// ── 7. FUNDING & CAPITAL TYPES ──
export const MASTER_FUNDING_TYPES = [
  "Grant",
  "Subsidy + Support",
  "Capital Subsidy",
  "Equity / Angel Investment",
  "Soft Loan / Low-Interest Debt",
  "Credit Guarantee (CGTMSE)",
  "Compute / GPU Subsidy",
  "Reimbursement Grant",
  "Convertible Note / SAFE",
  "Other / Blended Capital (Specify)",
] as const;

// ── 8. SCHEME / FUND JURISDICTION CATEGORIES ──
export const MASTER_CATEGORY_TYPES = [
  "Central Govt",
  "State Govt",
  "Private VC / Angel",
  "Foreign / Global",
  "Corporate CSR / Foundation",
  "Other / Consortium (Specify)",
] as const;

// ── 9. GEOGRAPHIC SCOPE ──
export const MASTER_GEOGRAPHIC_SCOPES = [
  "Tamil Nadu",
  "All India",
  "Regional / Specific States",
  "Global / International",
  "Other / Specific Region (Specify)",
] as const;

// ── 10. ASSISTANCE GOALS & QUANTUM (Y TAXONOMY) ──
export const ASSISTANCE_GOALS = [
  "ALL",
  "Capital Grant / Seed Subsidy",
  "Subsidized Debt / Term Loan / Working Capital",
  "Equity Investment / Angel / Seed Fund",
  "R&D / Prototype / Product Development",
  "Market Access / Export / Trade Promotion",
  "Infrastructure / Technology Upgradation / Machinery",
] as const;

export const SUPPORT_TYPES_BY_GOAL: Record<string, readonly string[]> = {
  "Capital Grant / Seed Subsidy": [
    "All Capital Grants",
    "Direct Project Subsidy (Capex)",
    "Proof of Concept / Prototype Grant",
    "Marketing / Packaging / Branding Grant",
    "Special Affirmative Quota Grant (SC/ST/Women)",
  ],
  "Subsidized Debt / Term Loan / Working Capital": [
    "All Subsidized Debt",
    "Collateral-Free Bank Loan (CGTMSE)",
    "Micro-Enterprise Loan (MUDRA)",
    "State Enterprise Term Loan (TIIC / Needs)",
    "Interest Subvention / Soft Loan",
  ],
  "Equity Investment / Angel / Seed Fund": [
    "All Equity Funds",
    "Government Seed Fund (SISFS)",
    "State Angel Fund (Tanfund / AngelsTN)",
    "Venture Capital / Growth Co-Investment",
  ],
  "R&D / Prototype / Product Development": [
    "All R&D & Tech Support",
    "Innovation Grant (TANSEED / IVP)",
    "Patent / IP Reimbursement",
    "Biotech / DeepTech Challenge Fund",
  ],
  "Market Access / Export / Trade Promotion": [
    "All Market Access",
    "GeM Public Procurement Preference",
    "Export Incentive / Overseas Fair Subsidy",
    "E-Commerce Onboarding Support",
  ],
  "Infrastructure / Technology Upgradation / Machinery": [
    "All Infrastructure & Machinery",
    "Capital Machinery Subsidy (CLCSS / Credit Linked)",
    "Common Facility Centre / Cluster Grant",
    "Testing / Quality Certification Subsidy (ZED / ISO)",
  ],
};

export const FUNDING_QUANTUM_RANGES = [
  "ANY_AMOUNT",
  "MICRO (< ₹5 Lakhs)",
  "SMALL (₹5 Lakhs – ₹25 Lakhs)",
  "MEDIUM (₹25 Lakhs – ₹1 Crore)",
  "LARGE (₹1 Crore – ₹5 Crores)",
  "EXPANSION (> ₹5 Crores)",
] as const;

export const TIMEFRAME_OPTIONS = [
  "ANY_TIMEFRAME",
  "IMMEDIATE (< 30 Days)",
  "NEAR_TERM (1 to 3 Months)",
  "MEDIUM_TERM (3 to 6 Months)",
  "STRATEGIC (> 6 Months)",
] as const;

export const CONSULTATION_CATEGORIES = [
  "GENERAL",
  "BUSINESS_MODEL",
  "FUNDING_SCHEME",
  "LEGAL_COMPLIANCE",
  "FINANCE_TAX",
  "MARKETING_SALES",
  "TECH_PRODUCT",
  "OPERATIONS_SUPPLY_CHAIN",
  "IP_PATENT",
  "EXPORT_TRADE",
] as const;

export const ASPIRANT_CONTACT_PURPOSES = [
  "General check-in",
  "Profile completion reminder",
  "Mentorship follow-up",
  "Consultation follow-up",
  "Scheme guidance follow-up",
  "Support request follow-up",
] as const;
