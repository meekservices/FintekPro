# API Setu & Entity Locker Reapplication Pack

**Entity:** MS FINTEKPRO ADVISORS LLP  
**API Setu Client / Issuer ID:** `com.fintekpro`  
**Partner Portal Reference ID:** `#129798`  
**Registered Portal Email:** `support@fintekpro.com`  
**Platform Domain:** `https://fintekpro.com`  
**Date Prepared:** 19 December 2026

---

## 1. Nodal Officer Authorization Letter (For Entity Locker Reapplication)

> **Instructions:** Print on **MS FINTEKPRO ADVISORS LLP** official letterhead, verify/fill the bracketed `[...]` fields against your Certificate of Incorporation (`M28287234`) and GST certificate, sign with LLP stamp by a Designated Partner, and save as `Nodal_Officer_Authorization_Letter_FintekPro.pdf`.

```text
[ON THE OFFICIAL LETTERHEAD OF MS FINTEKPRO ADVISORS LLP]

Date: 19 December 2026

To,
The Director / Partner Onboarding Team,
National e-Governance Division (NeGD) / Digital India Corporation (DIC),
API Setu & Entity Locker Division,
Ministry of Electronics and Information Technology (MeitY),
Government of India, New Delhi.

Subject: Authorization of Nodal Officer for Entity Locker & API Setu Partner Portal
Reference: Partner Portal Reference ID #129798 | Client / Issuer ID: com.fintekpro

Dear Sir / Madam,

We, MS FINTEKPRO ADVISORS LLP (LLPIN: [VERIFY: ACD-6942], PAN: [INSERT LLP PAN],
GSTIN: [INSERT GSTIN]), having our registered office at [INSERT FULL REGISTERED OFFICE
ADDRESS AS PER CERTIFICATE OF INCORPORATION], hereby formally nominate and authorize
the following official as our Nodal Officer for onboarding, integration, compliance,
and correspondence with Digital India Corporation (DIC) / National e-Governance
Division (NeGD) for Entity Locker, DigiLocker, MeriPehchaan, and API Setu services:

  Name of Nodal Officer   : Swagatika Mohanty
  Designation             : [INSERT DESIGNATION, e.g. Designated Partner / Compliance Officer]
  DPIN / DIN (if any)     : [INSERT DPIN / N/A]
  Official Email ID       : swagatika@fintekpro.com
  Alternate Email ID      : support@fintekpro.com
  Mobile Number           : [INSERT 10-DIGIT MOBILE NUMBER]
  Platform / Website      : https://fintekpro.com

The above-named Nodal Officer is duly authorized to:
1. Submit applications, supporting documents, and technical configurations on the
   API Setu / Entity Locker / DigiLocker Partner Portal on behalf of MS FINTEKPRO
   ADVISORS LLP;
2. Manage API credentials, consent templates, and security/CERT-In audit compliance;
3. Act as the single point of contact for all regulatory, operational, and security
   communications with NeGD / DIC.

We confirm that all data accessed through Entity Locker / API Setu / DigiLocker
services will be used strictly with explicit user/entity consent and in compliance
with the Information Technology Act, 2000, the DPDP Act, 2023, and applicable
NeGD / SEBI / PMLA guidelines.

Thanking you.

Yours faithfully,

For MS FINTEKPRO ADVISORS LLP

______________________________
Name: [NAME OF AUTHORIZING DESIGNATED PARTNER]
Designation: Designated Partner
DPIN: [INSERT DPIN]
Date: 19 December 2026
Place: [CITY]

[OFFICIAL LLP STAMP / SEAL]

Specimen Signature of Nodal Officer:
______________________________
Swagatika Mohanty
```

---

## 2. Revised Use-Case Description (For "APIs on API Setu" Reapplication)

> **Why the previous application was rejected:** `"it does not match the intended use case for these services"` — the prior submission described general individual KYC, which belongs under **DigiLocker / MeriPehchaan** (already approved). Use the text below when resubmitting **APIs on API Setu** (`Consumer - Data Verifier`), clearly stating statutory document/entity verification use cases.

### Revised Use-Case Text (Copy-Paste Ready)

> **Platform:** `https://fintekpro.com` operated by **MS FINTEKPRO ADVISORS LLP** (LLPIN: `[VERIFY: ACD-6942]`).
>
> **Regulatory Context:** FintekPro is a financial advisory and wealth-management platform serving Indian retail and corporate/HNI investors in alignment with SEBI/AMFI/PMLA KYC and due-diligence mandates (Registration details: `[INSERT ACTUAL SEBI / AMFI ARN / REGULATORY REG NO., OR REMOVE IF NOT APPLICABLE]`).
>
> **Specific Intended Use Case for APIs on API Setu (Consumer — Data Verifier):**
> We require access to verified government-issuer APIs on API Setu strictly for **real-time, consent-based verification of statutory documents and credentials** during investor, corporate-entity, and advisor onboarding (not for data resale or unauthorized aggregation):
> 1. **PAN & Tax Credential Verification (Income Tax Department / CBDT):** Real-time verification of investor and corporate PAN against self-declared details to prevent identity fraud and satisfy PMLA Rule 9 due diligence.
> 2. **Corporate / MSME Entity Verification (MCA / GSTN):** Verification of Certificate of Incorporation, LLPIN/CIN, and GST registration details for corporate/LLP treasury and institutional client onboarding.
> 3. **Professional / Advisor Credential Verification (NISM / Regulatory Issuers where available):** Verification of financial advisor certifications during agent/advisor empanelment on the platform.
>
> **Consent, Security & Data Governance:**
> - Every verification call is triggered only after explicit, auditable user/entity consent.
> - All API keys are stored server-side in encrypted secret management; no credentials are exposed client-side.
> - Production traffic runs over TLS 1.3 with full audit logging (`timestamp`, `user_id`, `purpose`, `consent_ref`).

---

## 3. Ready-to-Send Support Email / Ticket (To Reopen `#129798`)

> **How to submit:**
> - Join the DigiLocker / API Setu **Virtual Connect (Zoom)** support desk (Mon–Sat, 9:00 AM–9:00 PM IST): https://www.digilocker.gov.in/web/partners/help-and-support
> - Or raise a support ticket on https://apisetu.gov.in/ (and email from `support@fintekpro.com` if support provides a ticket email).

**Subject:** `Request to Reopen Rejected Consumer Services (Entity Locker & APIs on API Setu) – Ref #129798 | Client ID: com.fintekpro`

```text
Dear API Setu & DigiLocker Partners Support Team,

We are writing on behalf of MS FINTEKPRO ADVISORS LLP (Partner Portal Reference ID: #129798,
Client / Issuer ID: com.fintekpro, registered email: support@fintekpro.com).

Currently, our "Single Sign-On & Requestor API Services (DigiLocker & MeriPehchaan)"
application is Approved (22-Oct-2025). However, two of our consumer service applications
were previously rejected, and the Partner Portal (/service/list/consumer and
/service/type/consumer) does not provide a self-service Reapply or Resubmit option:

1. Entity Locker (Rejected on 24-Dec-2025)
   - Rejection Reason: "Please provide authorization letter for nodal"
   - Resolution: We have prepared the signed Nodal Officer Authorization Letter on
     MS FINTEKPRO ADVISORS LLP letterhead authorizing Swagatika Mohanty
     (swagatika@fintekpro.com) as Nodal Officer (attached / ready for upload).

2. APIs on API Setu (Rejected on 02-Sep-2026)
   - Rejection Reason: "it does not match the intended use case for these services"
   - Resolution: We have revised our use-case declaration to specifically scope our
     usage to consent-based statutory verification (PAN, MCA/GST corporate verification,
     and advisor credential verification) under PMLA/SEBI onboarding norms on
     https://fintekpro.com.

Request:
Kindly reset / reopen the "Entity Locker" and "APIs on API Setu" consumer service
requests under Reference ID #129798 (Client ID: com.fintekpro) so that we can upload
the Nodal Officer Authorization Letter and submit the revised use-case details.

Please let us know if any additional documentation is required from our end.

Warm regards,
Sangram Kesari Mohanty
MS FINTEKPRO ADVISORS LLP
Client ID: com.fintekpro | Ref ID: #129798
Email: support@fintekpro.com
Website: https://fintekpro.com
```

---

## 4. Action Checklist (All Open DigiLocker / API Setu Items)

| # | Item | Deadline | Owner / Action |
| :--- | :--- | :--- | :--- |
| 1 | **Fill & Sign Nodal Officer Authorization Letter** (Section 1 above) | Now | Print on letterhead, fill `[...]` fields, sign & stamp, export PDF. |
| 2 | **Request Reopening of `#129798`** via API Setu Support / Zoom VC | Now | Send Section 3 text + attach signed letter; ask to unlock **Entity Locker** & **APIs on API Setu**. |
| 3 | **DigiLocker `Purpose` & `Service Name` Compliance** (`com.fintekpro`) | **25 Dec 2026** | Once you configure `Add Authpartner` in MeriPehchaan Auth, ensure every OAuth redirect URL includes `purpose` and `service_name` (≤ 50 chars each). *(Currently 0 Auth Partners configured, so no live calls are being blocked.)* |
| 4 | **TLS 1.3 & SSL Upgrade** | **31 Dec 2026** | FintekPro (`node:22-alpine`) already supports TLS 1.3 natively with no cert pinning; do a fresh Cloud Run deploy before 31 Dec 2026 to refresh CA roots. |
| 5 | **CERT-In Security Audit** | **31 Jan 2027** | Required for active direct DigiLocker Requestor API access; email final report to `dl.management4@digitalindia.gov.in` with `MS FINTEKPRO ADVISORS LLP` & `com.fintekpro` in subject. |
| 6 | **Account Aggregator (AA)** *(Separate from API Setu)* | As planned | Onboard with **Setu by Pine Labs (`bridge.setu.co`)** or **Finvu** (requires SEBI/RBI-regulated FIU registration on Sahamati). |
