/**
 * Probe42 Integration Service
 *
 * Secondary / fallback provider for company director enrichment.
 * Activated automatically when CredHive is unavailable (API key missing,
 * quota exhausted, or repeated HTTP failures).
 *
 * Endpoints used:
 *   POST /v2/company/search          – search by name or CIN
 *   GET  /v2/company/{cin}           – company profile
 *   GET  /v2/company/{cin}/directors – director information
 *
 * Configuration (env vars):
 *   PROBE42_API_KEY      – required; service is no-op when absent
 *   PROBE42_BASE_URL     – optional; defaults to https://api.probe42.in/prod_new
 *
 * GCR compliance:
 *   - Stateless; no DB writes (persistence is handled by director-contact-service)
 *   - Retry: 3 attempts with exponential backoff (400 ms, 800 ms, 1600 ms)
 *   - Cache: 24 h TTL via distributedCache (same as CredHive)
 *   - Logs: structured JSON per { event, latency_ms, status }
 *   - Secrets: API key read from env only — never logged or exposed
 *   - Director response is normalised to the same `CredhiveDirector` shape so
 *     `runDirectorContactPipeline()` requires zero changes
 */

import axios, { AxiosInstance } from "axios";
import { distributedCache } from "../utils/distributed-cache";
import { logger } from "../logger";
import type { CredhiveDirector, CredhiveFinancialStatement } from "./credhive-service";

// ── Config ────────────────────────────────────────────────────────────────────

const PROBE42_API_KEY = (process.env.PROBE42_API_KEY ?? "").trim();
const PROBE42_BASE_URL = (
  process.env.PROBE42_BASE_URL ?? "https://api.probe42.in/probe_pro"
)
  .trim()
  .replace(/\/$/, "");
const PROBE42_API_VERSION = (process.env.PROBE42_API_VERSION ?? "1.3").trim();

const RETRY_DELAYS_MS = [400, 800, 1600];
const CACHE_TTL_S = 86_400; // 24 hours
const COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes on auth / IP-policy 403

// ── Response types (public) ───────────────────────────────────────────────────

export interface Probe42SearchResult {
  cin: string;
  company_name: string;
  status: string;
  company_type?: string;
  roc_state?: string;
  date_of_incorporation?: string;
}

export interface Probe42CompanyProfile {
  cin: string;
  company_name: string;
  status: string;
  company_type?: string;
  roc_state?: string;
  date_of_incorporation?: string;
  registered_address?: string;
  authorized_capital?: number;
  paid_up_capital?: number;
  sector?: string;
  industry?: string;
  email?: string;
  website?: string;
}

export interface Probe42SearchResponse {
  success: boolean;
  data?: Probe42SearchResult[];
  error?: string;
  isApiKeyMissing?: boolean;
}

export interface Probe42ProfileResponse {
  success: boolean;
  data?: Probe42CompanyProfile;
  error?: string;
  isApiKeyMissing?: boolean;
}

export interface Probe42DirectorsResponse {
  success: boolean;
  /** Normalised to CredhiveDirector shape so the pipeline consumes it unchanged */
  data?: CredhiveDirector[];
  error?: string;
  isApiKeyMissing?: boolean;
}

export interface Probe42FinancialsResponse {
  success: boolean;
  /** Normalised to CredhiveFinancialStatement shape */
  data?: CredhiveFinancialStatement[];
  error?: string;
  isApiKeyMissing?: boolean;
}

// ── Service ───────────────────────────────────────────────────────────────────

export class Probe42Service {
  private readonly client: AxiosInstance;
  private readonly available: boolean;
  private cooldownUntil = 0;

  constructor() {
    this.available = !!PROBE42_API_KEY;
    this.client = axios.create({
      baseURL: PROBE42_BASE_URL,
      timeout: 15_000,
      headers: {
        "x-api-key": PROBE42_API_KEY,
        "x-api-version": PROBE42_API_VERSION,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
    });
  }

  /** Returns true when PROBE42_API_KEY is configured */
  isAvailable(): boolean {
    return this.available;
  }

  /**
   * Purpose: Reset the circuit-breaker cooldown (intended for unit tests and manual retry).
   * Inputs: None.
   * Outputs: void.
   * Edge cases: Safe to call regardless of cooldown state.
   */
  resetCooldown(): void {
    this.cooldownUntil = 0;
  }

  /** Returns true while the service is in circuit-breaker cooldown after 401/403. */
  private _isInCooldown(): boolean {
    return Date.now() < this.cooldownUntil;
  }

  /** Check whether an identifier is an LLPIN (e.g. AAA-1234 / AAA-12345). */
  private _isLlpin(id: string): boolean {
    return /^[A-Z]{3}-\d{4,5}$/i.test(id.trim());
  }

  /**
   * Purpose: Fetch and cache Probe42 v1.3 base-details for a corporate CIN or LLPIN.
   * Inputs: id - normalized CIN or LLPIN; forceRefresh - bypass cache when true.
   * Outputs: Raw response root object containing company/llp & authorized_signatories.
   * Edge cases: Routes LLPINs to /llps/{id}/base-details and CINs to /companies/{id}/base-details.
   */
  private async _fetchBaseDetails(
    id: string,
    forceRefresh = false,
  ): Promise<any> {
    const normalized = id.trim().toUpperCase();
    const cacheKey = `probe42:base:${normalized}`;
    if (!forceRefresh) {
      const cached = await distributedCache.getJson<any>(cacheKey);
      if (cached) {
        return cached;
      }
    }

    const endpoint = this._isLlpin(normalized)
      ? `/llps/${encodeURIComponent(normalized)}/base-details`
      : `/companies/${encodeURIComponent(normalized)}/base-details`;

    const response = await this._withRetry(() => this.client.get(endpoint));
    const root: any = response.data?.data ?? response.data;
    await distributedCache.setJson(cacheKey, root, CACHE_TTL_S);
    return root;
  }

  // ── Search ────────────────────────────────────────────────────────────────

  /**
   * Purpose: Search companies or LLPs by name, CIN, or LLPIN via Probe42 v1.3.
   * Inputs: query - company name fragment, 21-character CIN, or LLPIN.
   * Outputs: Probe42SearchResponse with matched entities or structured error.
   * Edge cases: Short-circuits during 401/403 cooldown; routes exact CIN/LLPIN directly to base-details.
   */
  async searchCompanies(query: string): Promise<Probe42SearchResponse> {
    if (!this.available) {
      return this._unavailable<Probe42SearchResponse>({ data: [] });
    }
    if (this._isInCooldown()) {
      return {
        success: false,
        data: [],
        error: "Probe42 circuit breaker open due to recent auth/IP-policy rejection",
      };
    }

    const t0 = Date.now();
    const trimmed = query.trim();
    try {
      const isCin = /^[A-Z]{1}[0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/i.test(
        trimmed,
      );
      if (isCin || this._isLlpin(trimmed)) {
        const profileRes = await this.getCompanyProfile(trimmed.toUpperCase());
        if (profileRes.success && profileRes.data) {
          return {
            success: true,
            data: [
              {
                cin: profileRes.data.cin,
                company_name: profileRes.data.company_name,
                status: profileRes.data.status,
                company_type: profileRes.data.company_type,
                roc_state: profileRes.data.roc_state,
                date_of_incorporation: profileRes.data.date_of_incorporation,
              },
            ],
          };
        }
        return {
          success: false,
          data: [],
          error: profileRes.error,
          isApiKeyMissing: profileRes.isApiKeyMissing,
        };
      }

      const response = await this._withRetry(() =>
        this.client.get(`/entities?name=${encodeURIComponent(trimmed)}`),
      );

      const rows: any[] =
        response.data?.data?.entities ??
        response.data?.entities ??
        response.data?.data ??
        response.data?.results ??
        (Array.isArray(response.data) ? response.data : []);

      const data: Probe42SearchResult[] = rows.map((r: any) => ({
        cin: r.cin ?? r.llpin ?? r.company_cin ?? r.id ?? "",
        company_name: r.legal_name ?? r.company_name ?? r.name ?? "",
        status: r.efiling_status ?? r.company_status ?? r.status ?? "unknown",
        company_type: r.company_type ?? r.company_category ?? r.entity_type,
        roc_state: r.roc_state ?? r.roc_code,
        date_of_incorporation:
          r.date_of_incorporation ?? r.incorporation_date,
      }));

      this._log("PROBE42_SEARCH_SUCCESS", { query: trimmed, count: data.length, latency_ms: Date.now() - t0 });
      return { success: true, data };
    } catch (err: any) {
      return this._handleError<Probe42SearchResponse>(err, "PROBE42_SEARCH_ERROR", { query: trimmed, latency_ms: Date.now() - t0 });
    }
  }

  // ── Company profile ───────────────────────────────────────────────────────

  /**
   * Purpose: Fetch full company/LLP base profile by CIN or LLPIN via Probe42 v1.3.
   * Inputs: cin - corporate CIN or LLPIN; forceRefresh - bypass 24h cache.
   * Outputs: Probe42ProfileResponse.
   * Edge cases: Short-circuits during 401/403 cooldown.
   */
  async getCompanyProfile(
    cin: string,
    forceRefresh = false,
  ): Promise<Probe42ProfileResponse> {
    if (!this.available) {
      return this._unavailable<Probe42ProfileResponse>();
    }
    if (this._isInCooldown()) {
      return {
        success: false,
        error: "Probe42 circuit breaker open due to recent auth/IP-policy rejection",
      };
    }

    const cacheKey = `probe42:profile:${cin}`;
    if (!forceRefresh) {
      const cached = await distributedCache.getJson<Probe42CompanyProfile>(cacheKey);
      if (cached) {
        this._log("PROBE42_PROFILE_CACHE_HIT", { cin });
        return { success: true, data: cached };
      }
    }

    const t0 = Date.now();
    try {
      const root: any = await this._fetchBaseDetails(cin, forceRefresh);
      const d: any = root?.company ?? root?.llp ?? root;

      const profile: Probe42CompanyProfile = {
        cin: d.cin ?? d.llpin ?? cin,
        company_name: d.legal_name ?? d.company_name ?? d.name ?? "",
        status: d.efiling_status ?? d.company_status ?? d.status ?? "unknown",
        company_type: d.company_type ?? d.company_category ?? d.classification,
        roc_state: d.roc_state ?? d.roc_code,
        date_of_incorporation: d.date_of_incorporation ?? d.incorporation_date,
        registered_address: this._stringifyAddress(d.registered_address),
        authorized_capital: this._num(d.authorized_capital),
        paid_up_capital: this._num(d.paid_up_capital),
        sector: d.sector ?? d.industry_class,
        industry: d.industry ?? d.sub_industry,
        email: d.email ?? d.email_id,
        website: d.website ?? d.url,
      };

      await distributedCache.setJson(cacheKey, profile, CACHE_TTL_S);
      this._log("PROBE42_PROFILE_SUCCESS", { cin, latency_ms: Date.now() - t0 });
      return { success: true, data: profile };
    } catch (err: any) {
      return this._handleError<Probe42ProfileResponse>(err, "PROBE42_PROFILE_ERROR", { cin, latency_ms: Date.now() - t0 });
    }
  }

  // ── Directors ─────────────────────────────────────────────────────────────

  /**
   * Purpose: Fetch directors / authorized signatories for a company or LLP by CIN/LLPIN.
   * Inputs: cin - 21-character CIN or LLPIN.
   * Outputs: Probe42DirectorsResponse normalized to CredhiveDirector[].
   * Edge cases: Reads authorized_signatories from v1.3 base-details first; falls back to /companies/{cin}/directors only if key is absent.
   */
  async getDirectors(cin: string): Promise<Probe42DirectorsResponse> {
    if (!this.available) {
      return this._unavailable<Probe42DirectorsResponse>({ data: [] });
    }
    if (this._isInCooldown()) {
      return {
        success: false,
        data: [],
        error: "Probe42 circuit breaker open due to recent auth/IP-policy rejection",
      };
    }

    const cacheKey = `probe42:directors:${cin}`;
    const cached = await distributedCache.getJson<CredhiveDirector[]>(cacheKey);
    if (cached) {
      this._log("PROBE42_DIRECTORS_CACHE_HIT", { cin, count: cached.length });
      return { success: true, data: cached };
    }

    const t0 = Date.now();
    try {
      const root: any = await this._fetchBaseDetails(cin);
      let rows: any[] =
        root?.authorized_signatories ??
        root?.signatories ??
        root?.partners ??
        root?.directors ??
        [];

      const hasSignatoryKey =
        root &&
        typeof root === "object" &&
        ("authorized_signatories" in root ||
          "signatories" in root ||
          "partners" in root ||
          "directors" in root);

      if (rows.length === 0 && !hasSignatoryKey && !this._isLlpin(cin)) {
        const response = await this._withRetry(() =>
          this.client.get(`/companies/${encodeURIComponent(cin)}/directors`),
        );
        rows =
          response.data?.data?.directors ??
          response.data?.directors ??
          response.data?.data ??
          (Array.isArray(response.data) ? response.data : []);
      }

      // Normalise Probe42 fields → CredhiveDirector
      const directors: CredhiveDirector[] = (Array.isArray(rows) ? rows : []).map(
        (r: any) => this._normaliseDirector(r),
      );

      await distributedCache.setJson(cacheKey, directors, CACHE_TTL_S);
      this._log("PROBE42_DIRECTORS_SUCCESS", { cin, count: directors.length, latency_ms: Date.now() - t0 });
      return { success: true, data: directors };
    } catch (err: any) {
      return this._handleError<Probe42DirectorsResponse>(err, "PROBE42_DIRECTORS_ERROR", { cin, latency_ms: Date.now() - t0 });
    }
  }

  // ── Financials ────────────────────────────────────────────────────────────

  /**
   * Purpose: Fetch financial statements (up to 5 years) by CIN or LLPIN via Probe42 v1.3 comprehensive-details.
   * Inputs: cin - corporate CIN or LLPIN; forceRefresh - bypass 24h cache.
   * Outputs: Probe42FinancialsResponse normalized to CredhiveFinancialStatement[].
   * Edge cases: Short-circuits during 401/403 cooldown.
   */
  async getFinancials(
    cin: string,
    forceRefresh = false,
  ): Promise<Probe42FinancialsResponse> {
    if (!this.available) {
      return this._unavailable<Probe42FinancialsResponse>({ data: [] });
    }
    if (this._isInCooldown()) {
      return {
        success: false,
        data: [],
        error: "Probe42 circuit breaker open due to recent auth/IP-policy rejection",
      };
    }

    const cacheKey = `probe42:financials:${cin}`;
    if (!forceRefresh) {
      const cached =
        await distributedCache.getJson<CredhiveFinancialStatement[]>(cacheKey);
      if (cached) {
        this._log("PROBE42_FINANCIALS_CACHE_HIT", { cin, count: cached.length });
        return { success: true, data: cached };
      }
    }

    const t0 = Date.now();
    try {
      const normalized = cin.trim().toUpperCase();
      const endpoint = this._isLlpin(normalized)
        ? `/llps/${encodeURIComponent(normalized)}/comprehensive-details`
        : `/companies/${encodeURIComponent(normalized)}/comprehensive-details`;
      const response = await this._withRetry(() => this.client.get(endpoint));
      const root: any = response.data?.data ?? response.data;
      const raw: any[] =
        root?.financials ??
        response.data?.data?.financials ??
        response.data?.financials ??
        (Array.isArray(root) ? root : []);

      const mapped: CredhiveFinancialStatement[] = raw.map((r: any) => ({
        financial_year: r.financial_year || r.fy || r.year || "",
        period_end: r.period_end || r.balance_sheet_date,
        revenue: this._num(r.revenue || r.total_revenue || r.net_sales || r.total_income),
        ebitda: this._num(r.ebitda || r.operating_profit),
        ebit: this._num(r.ebit || r.operating_income || r.pbit),
        pbt: this._num(r.pbt || r.profit_before_tax),
        pat: this._num(r.pat || r.profit_after_tax || r.net_profit),
        net_profit: this._num(r.net_profit || r.profit_after_tax || r.pat),
        total_assets: this._num(r.total_assets || r.assets),
        total_liabilities: this._num(r.total_liabilities || r.liabilities),
        networth: this._num(r.networth || r.shareholders_equity || r.net_worth || r.shareholders_funds),
        share_capital: this._num(r.share_capital || r.equity_share_capital || r.paid_up_capital),
        reserves: this._num(r.reserves || r.reserves_and_surplus),
        total_debt: this._num(r.total_debt || r.total_borrowings || r.borrowings),
        long_term_debt: this._num(r.long_term_debt || r.long_term_borrowings),
        short_term_debt: this._num(r.short_term_debt || r.short_term_borrowings),
        cash_and_equivalents: this._num(r.cash_and_equivalents || r.cash_and_bank_balances || r.cash_and_bank),
        operating_cash_flow: this._num(r.operating_cash_flow || r.cash_from_operations),
        investing_cash_flow: this._num(r.investing_cash_flow || r.cash_from_investing),
        financing_cash_flow: this._num(r.financing_cash_flow || r.cash_from_financing),
        free_cash_flow: this._num(r.free_cash_flow),
        capex: this._num(r.capex || r.capital_expenditure),
      }));

      await distributedCache.setJson(cacheKey, mapped, CACHE_TTL_S);
      this._log("PROBE42_FINANCIALS_SUCCESS", { cin, count: mapped.length, latency_ms: Date.now() - t0 });
      return { success: true, data: mapped };
    } catch (err: any) {
      return this._handleError<Probe42FinancialsResponse>(err, "PROBE42_FINANCIALS_ERROR", { cin, latency_ms: Date.now() - t0 });
    }
  }

  // ── Private helpers ───────────────────────────────────────────────────────

  /**
   * Normalise a raw Probe42 director object to the `CredhiveDirector` shape.
   * Probe42 field names are mapped based on the documented API response.
   * Add additional field aliases here if the actual shape differs.
   */
  private _normaliseDirector(r: any): CredhiveDirector {
    // Probe42 uses various aliases — handle them all
    const din: string =
      r.din ?? r.director_din ?? r.dpin ?? "";
    const name: string =
      r.name ?? r.director_name ?? r.full_name ?? "";
    const designation: string =
      r.designation ?? r.director_designation ?? r.role ?? "Director";
    const mobile: string | undefined =
      r.mobile ?? r.phone ?? r.contact_number ?? r.director_mobile ?? undefined;
    const email: string | undefined =
      r.email ?? r.director_email ?? undefined;

    // Probe42 may use "cessation_date" or "date_of_cessation"
    const dateCessation: string | undefined =
      r.date_of_cessation ?? r.cessation_date ?? r.cessation ?? undefined;
    const dateAppointment: string | undefined =
      r.date_of_appointment ?? r.appointment_date ?? r.appointment ?? undefined;

    // Determine active status from Probe42's is_active flag or cessation date
    const isActive: boolean =
      typeof r.is_active === "boolean"
        ? r.is_active
        : typeof r.status === "string"
          ? r.status.toLowerCase() === "active"
          : !dateCessation; // fallback: has no cessation date → still active

    return {
      din,
      name,
      designation,
      date_of_appointment: dateAppointment,
      date_of_cessation: dateCessation,
      is_active: isActive,
      mobile,
      email,
      shareholding_percentage: this._num(
        r.shareholding_percentage ?? r.shareholding,
      ),
      is_promoter: r.is_promoter ?? r.promoter ?? false,
      executive_type: r.executive_type ?? r.director_type,
    };
  }

  /** Retry an axios call with exponential backoff — 3 max attempts */
  private async _withRetry<T>(
    fn: () => Promise<T>,
    attempt = 0,
  ): Promise<T> {
    try {
      return await fn();
    } catch (err: any) {
      const status: number = err?.response?.status ?? 0;
      // Do not retry on 4xx auth/not-found — only transient errors
      if (attempt >= RETRY_DELAYS_MS.length || (status >= 400 && status < 500)) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, RETRY_DELAYS_MS[attempt]));
      return this._withRetry(fn, attempt + 1);
    }
  }

  /** Return a graceful "unavailable" response when API key not configured */
  private _unavailable<T extends { success: boolean; error?: string; isApiKeyMissing?: boolean }>(
    extra?: Partial<T>,
  ): T {
    return { success: false, error: "PROBE42_API_KEY not configured", isApiKeyMissing: true, ...extra } as T;
  }

  /** Structured error handler — maps HTTP status, IP-whitelist 403, and circuit-breaker cooldown */
  private _handleError<T extends { success: boolean; error?: string; isApiKeyMissing?: boolean }>(
    err: any,
    event: string,
    ctx: Record<string, unknown>,
  ): T {
    const status: number = err?.response?.status ?? 0;
    const isAuth = status === 401 || status === 403;
    const rawMsg = String(err?.response?.data?.Message ?? err?.response?.data?.message ?? "");
    const isIpPolicyBlock = status === 403 && rawMsg.includes("resource-based policy");

    if (isAuth) {
      this.cooldownUntil = Date.now() + COOLDOWN_MS;
    }

    const errorCode = isIpPolicyBlock
      ? "PROBE42_EGRESS_IP_NOT_WHITELISTED"
      : isAuth
        ? "PROBE42_AUTH_FAILED"
        : "PROBE42_REQUEST_FAILED";

    const message: string = isIpPolicyBlock
      ? "Probe42 API Gateway rejected egress IP (whitelist required in Probe42 console)"
      : isAuth
        ? "Invalid PROBE42_API_KEY — check your credentials"
        : (err?.message ?? "Probe42 request failed");

    logger.error(event, {
      event,
      ...ctx,
      http_status: status || undefined,
      error_code: errorCode,
      message,
      retryable: !isAuth,
      status: "error",
    });

    return { success: false, error: message, isApiKeyMissing: isAuth && !isIpPolicyBlock } as T;
  }

  private _log(event: string, ctx: Record<string, unknown>): void {
    logger.info(event, { event, ...ctx, status: "ok" });
  }

  private _num(v: any): number | undefined {
    if (v === undefined || v === null) return undefined;
    const n = Number(v);
    return isNaN(n) ? undefined : n;
  }

  private _stringifyAddress(addr: any): string | undefined {
    if (!addr) return undefined;
    if (typeof addr === "string") return addr;
    return [addr.address_line, addr.city, addr.state, addr.pincode]
      .filter(Boolean)
      .join(", ");
  }
}

// ── Singleton export ──────────────────────────────────────────────────────────

export const probe42Service = new Probe42Service();
