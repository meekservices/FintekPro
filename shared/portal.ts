export enum PortalType {
  MAIN = 'main',
  PARTNER = 'partner',
  AGENT = 'agent',
  CA = 'ca',
  ADMIN = 'admin',
}

export interface PortalBrandConfig {
  portalType: PortalType;
  logoPath: string;
  label: string;
  tagline: string;
  primaryColor: string;
  accentColor: string;
  sidebarBg: string;
  sidebarText: string;
}

export const PORTAL_BRAND_CONFIG: Record<PortalType, PortalBrandConfig> = {
  [PortalType.MAIN]: {
    portalType: PortalType.MAIN,
    logoPath: '/api/system/portal-logo/main',
    label: 'FintekPro',
    tagline: 'Your Financial Future, Simplified',
    primaryColor: '#2563EB',
    accentColor: '#3B82F6',
    sidebarBg: '#1A2B3D',
    sidebarText: '#E2E8F0',
  },
  [PortalType.PARTNER]: {
    portalType: PortalType.PARTNER,
    logoPath: '/api/system/portal-logo/partner',
    label: 'FintekPro | Partner',
    tagline: 'Grow With Us',
    primaryColor: '#7C3AED',
    accentColor: '#8B5CF6',
    sidebarBg: '#2D1B4E',
    sidebarText: '#E9D5FF',
  },
  [PortalType.AGENT]: {
    portalType: PortalType.AGENT,
    logoPath: '/api/system/portal-logo/partner',
    label: 'FintekPro | Partner',
    tagline: 'Empower Your Clients',
    primaryColor: '#059669',
    accentColor: '#10B981',
    sidebarBg: '#1B3D2F',
    sidebarText: '#D1FAE5',
  },
  [PortalType.CA]: {
    portalType: PortalType.CA,
    logoPath: '/api/system/portal-logo/ca',
    label: 'TaxLegal',
    tagline: 'CA · CS · Legal Practice Platform — Powered by FintekPro',
    primaryColor: '#0284C7',
    accentColor: '#38BDF8',
    sidebarBg: '#0C2B4E',
    sidebarText: '#E0F2FE',
  },
  [PortalType.ADMIN]: {
    portalType: PortalType.ADMIN,
    logoPath: '/api/system/portal-logo/admin',
    label: 'FintekPro | Admin',
    tagline: 'Platform Control Center',
    primaryColor: '#DC2626',
    accentColor: '#EF4444',
    sidebarBg: '#3D1B1B',
    sidebarText: '#FEE2E2',
  },
};

export const TAXLEGAL_ISOLATION_POLICY = {
  productName: 'TaxLegal',
  attribution: 'Powered by FintekPro',
  domain: 'taxlegal.fintekpro.com',
  boundaryHeader: 'taxlegal-isolated',
  compliancePerimeter: 'b2b_professional_practice_saas',
  policyDocumentCode: 'TAXLEGAL-POL-SOP-2026-01',
  policyVersion: '2.0.0',
  aiGovernanceStandard: 'TL-AI v1.0',
  independentFromFintekProPolicy: true,
  governingBodies: ['ICAI', 'ICSI', 'BCI'] as const,
  dpdpRole: 'data_processor',
  privilegeStandard: 'BSA_2023_SEC_132',
  nonSolicitationGuarantee:
    'Practice client rosters, working papers, privileged legal matters (BSA 2023 Sec. 132), and encrypted ITD/GSTN/MCA portal credentials are strictly isolated from wealth distribution. Zero fee-splitting, zero solicitation (BCI Rule 36 / ICAI / ICSI), and zero cross-selling.',
  isolatedApiPrefixes: ['/api/ca', '/api/legal-library', '/api/tax-law'] as const,
  isolatedSchemaPrefixes: ['ca_', 'legal_'] as const,
} as const;

/**
 * Isolation metadata for independent UpRank by FintekPro continuing education platform.
 * Purpose: Provide a canonical typed policy descriptor for UpRank's out-of-perimeter boundary.
 */
export const UPRANK_ISOLATION_POLICY = {
  productName: 'UpRank',
  attribution: 'By FintekPro',
  domain: 'uprank.fintekpro.com',
  legacyDomain: 'academy.fintekpro.com',
  compliancePerimeter: 'out_of_perimeter_continuing_education',
  policyDocumentCode: 'UPRANK-POL-SOP-2026-01',
  policyVersion: '1.0.0',
  independentFromFintekProPolicy: true,
  database: 'academy_db',
  cloudRunService: 'academy-app',
  firebaseSite: 'academy-fintekpro',
  permittedBridge: 'offline_hmac_upr5cr_coupon_zero_pii',
} as const;

/**
 * Isolation metadata for independent Gurukul by FintekPro K-12 & Beyond-12 academic platform.
 * Purpose: Provide a canonical typed policy descriptor for Gurukul's DPDP Sec. 9 child-safe boundary.
 */
export const GURUKUL_ISOLATION_POLICY = {
  productName: 'Gurukul',
  attribution: 'By FintekPro',
  domain: 'gurukul.fintekpro.com',
  compliancePerimeter: 'out_of_perimeter_k12_academic_education',
  policyDocumentCode: 'GURUKUL-OPS-SOP',
  policyVersion: '1.0.0',
  aiGovernanceStandard: 'AI_SAFETY_AND_INTEGRITY_POLICY v1.0.0',
  dpdpChildSafetySection: 'DPDP_2023_SEC_9',
  independentFromFintekProPolicy: true,
  database: 'gurukul_db',
  cloudRunService: 'gurukul-app',
  publisherJob: 'gurukul-youtube-publisher',
  firebaseSite: 'gurukul-fintekpro',
  permittedBridge: 'zero_pii_federated_telemetry_and_grkref_coupon',
} as const;

/** Unified registry of all three independently governed satellite platform boundaries. */
export const SATELLITE_ISOLATION_POLICIES = {
  taxlegal: TAXLEGAL_ISOLATION_POLICY,
  uprank: UPRANK_ISOLATION_POLICY,
  gurukul: GURUKUL_ISOLATION_POLICY,
} as const;

export function resolvePortalType(subdomain: string): PortalType {
  switch (subdomain) {
    case 'partner': return PortalType.PARTNER;
    case 'agent': return PortalType.AGENT;
    case 'ca':
    case 'taxlegal':
      return PortalType.CA;
    case 'admin': return PortalType.ADMIN;
    default: return PortalType.MAIN;
  }
}
