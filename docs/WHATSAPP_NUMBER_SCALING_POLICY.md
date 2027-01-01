# FintekPro WhatsApp Number Scaling Policy

**Document Reference**: `FP-COMM-POL-2027-01`  
**Standard Version**: `v1.0.0`  
**Effective Date**: January 1, 2027  
**Verified Meta Business Portfolio**: `FINTEKPRO FINANCIAL SERVICES LLP` (`2052104949056154`)  
**Verified Meta WABA**: `Fintekpro` (`2105450686672077`, Payment Method: Active)

---

## 1. Phase 1 — Consolidated Single Number (< 100 Active Clients)

Until the platform crosses **100 active clients**, ALL FintekPro ecosystem traffic — authentication OTPs, transactional intimations, festival greetings, marketing updates, and satellite notifications — runs on the **single verified production number**:

| Property | Value |
| :--- | :--- |
| **Display Number** | **`+91 96868 54321`** |
| **Meta Phone Number ID** | **`1503048006234025`** |
| **Verified Display Name** | **`FintekPro`** (`APPROVED`) |
| **Quality Rating Target** | **`GREEN`** |
| **Cloud Run Services Bound** | `fintekpro-app`, `academy-app`, `gurukul-app`, `taxlegal-app` |

### Approved Single-Number Template Set
| Template Name | Category | Secret / Env Binding | Purpose |
| :--- | :--- | :--- | :--- |
| `fintekpro_login_otp` | `AUTHENTICATION` | `META_WHATSAPP_OTP_TEMPLATE` | Login & reset OTPs with Copy Code button |
| `fintekpro_transaction_alert` | `UTILITY` | `META_WHATSAPP_TRANSACTION_TEMPLATE` | Order, SIP, KYC, portfolio, dividend & compliance intimations |
| `fintekpro_festival_greeting` | `MARKETING` | `META_WHATSAPP_FESTIVAL_TEMPLATE` | Opted-in festival greetings & promotions with mandatory `"Stop promotions"` quick-reply button |

### Mandatory Quality-Rating Guardrails (Phase 1)
1. **Opt-in only**: Marketing & festival sends require `users.marketingConsent === true`.
2. **One-tap opt-out**: Every marketing/festival template includes `"Stop promotions"`; inbound webhook (`POST /api/webhooks/meta-whatsapp`) automatically records `marketingConsent: false` via `whatsAppMarketingService.recordOptOutByPhone()`.
3. **Quality-score monitor**: If `+91 96868 54321` drops from `GREEN` to `YELLOW`, immediately pause marketing/festival blasts and expedite Phase 2 separation.

---

## 2. Phase 2 — Sequential 3-Number Expansion (> 100 Active Clients)

After crossing **100 active clients**, add **3 additional numbers one by one** under the **same verified WABA (`2105450686672077`)** (sharing existing Business Verification, billing, and System User token; **₹0 extra Meta monthly platform fee** — only SIM + per-message conversation costs):

| Sequence | Target Number Role | Display Name | Meta Category | Webhook / Secret Activation |
| :---: | :--- | :--- | :--- | :--- |
| **+1** | **`uprank.fintekpro.com`** (`academy-app`) | `UpRank by FintekPro` | Education | Banking, Finance, Insurance & Admin CE/certifications; bind phone-level `override_callback_uri` + update `academy-app` `META_WHATSAPP_PHONE_NUMBER_ID` |
| **+2** | **`gurukul.fintekpro.com`** (`gurukul-app`) | `Gurukul by FintekPro` | Education | K-12 parent/student/school alerts (DPDP Sec. 9 child-safety isolation); bind phone-level `override_callback_uri` + update `gurukul-app` `WHATSAPP_PHONE_NUMBER_ID` |
| **+3** | **Marketing / `taxlegal.fintekpro.com`** | `FintekPro Updates` *(or `TaxLegal by FintekPro`)* | Finance / Professional Services | Set `META_WHATSAPP_MARKETING_PHONE_NUMBER_ID` in GCP Secret Manager (zero code change required — `whatsAppMarketingService` automatically routes marketing traffic to the dedicated line) |

---

## 3. 3-Pillar Justification (GCR v1.1)
1. **Performance Gain**: Single-number simplicity under 100 clients; post-100 sequential isolation gives each perimeter independent `80 msg/s` throughput and protects OTP delivery from marketing spikes.
2. **Cost Impact**: Zero wasted SIM/maintenance overhead pre-100 clients; **₹0 Meta platform fee** per additional number under WABA `2105450686672077` when expanded post-100.
3. **Regulatory & Operational Simplicity**: Instant single-env-var cutover (`META_WHATSAPP_MARKETING_PHONE_NUMBER_ID`) plus phone-level `override_callback_uri` preserves `INFRA-POLICY v2.3` DB/session isolation with zero cross-service coupling.
