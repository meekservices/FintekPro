import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import express, { type Express, type Request, type Response } from "express";
import { randomUUID } from "crypto";
import { APP_VERSION } from "../../shared/version";
import { bootState } from "../utils/boot-state";
import { globalLimiter } from "../middleware/rate-limiter";
import { logger } from "../logger";
import { distributedTracingMiddleware } from "../telemetry";

// ── Allowed CORS origins ────────────────────────────────────────────────────
const PROD_ORIGINS = [
	"https://fintekpro.com",
	"https://admin.fintekpro.com",
	"https://partner.fintekpro.com",
	"https://taxlegal.fintekpro.com",
	"https://ca.fintekpro.com",
	"https://ins.fintekpro.com",
	"https://fintekpro-app-7f3fb64pqq-el.a.run.app",
	"https://fintekpro-app-124901641600.asia-south1.run.app",
];

const DEV_ONLY_ORIGINS = [
	"http://localhost:5173",
	"http://localhost:5000",
	"http://0.0.0.0:5000",
];

function getAllowedOrigins(): string[] {
	return process.env.NODE_ENV === "production"
		? PROD_ORIGINS
		: [...PROD_ORIGINS, ...DEV_ONLY_ORIGINS];
}

// Strict anchored pattern for FintekPro's own Cloud Run revision/preview URLs only
const FINTEKPRO_CLOUD_RUN_ORIGIN_RE =
	/^https:\/\/(?:[a-z0-9-]+---)?fintekpro-app-(?:7f3fb64pqq-el\.a|124901641600\.asia-south1)\.run\.app$/;

// External independent platforms explicitly excluded from FintekPro's *.fintekpro.com CORS perimeter
const RING_FENCED_EXTERNAL_ORIGINS = new Set([
	"https://uprank.fintekpro.com",
	"https://academy.fintekpro.com",
]);

export function isAllowedCorsOrigin(
	origin: string | undefined,
	allowedOrigins: string[],
) {
	if (!origin) return true; // same-origin requests
	if (RING_FENCED_EXTERNAL_ORIGINS.has(origin.toLowerCase())) return false;

	return (
		allowedOrigins.includes(origin) ||
		// Any *.fintekpro.com subdomain
		/^https:\/\/[a-z0-9-]+\.fintekpro\.com$/.test(origin) ||
		// Strictly FintekPro's own GCP project Cloud Run preview URLs
		FINTEKPRO_CLOUD_RUN_ORIGIN_RE.test(origin)
	);
}

export function registerPrebootMiddleware(app: Express) {
	// ── Cloud Run: trust the Google Frontend proxy for real IPs ─────────────
	app.set("trust proxy", 1);

	// ── INFRA-M1: Gzip compression ────────────────────────────────────────────
	// Compresses JSON API responses and static assets before sending to client.
	// threshold:1024 — skip compression for very small responses (<1KB, not worth it).
	// level:6 — balanced compression (Node default). Level 9 = smaller but ~30% slower.
	// Expected savings: 60–80% reduction on API JSON responses over mobile connections.
	app.use(compression({ level: 6, threshold: 1024 }));

	// ── INFRA-M4: Structured Access Log (SEBI Audit Trail) ────────────────────
	// Logs every API request with user_id, endpoint, method, status, latency_ms.
	// SEBI Investment Advisory Regulations 2020 require a 5-year audit trail of
	// all advisor actions. Cloud Logging retains structured logs automatically.
	// Non-API paths (static assets) are excluded to reduce log volume.
	app.use((req: Request, res: Response, next) => {
		if (!req.path.startsWith("/api")) return next();
		const start = Date.now();
		res.on("finish", () => {
			const latencyMs = Date.now() - start;
			const userId =
				(req as any).session?.userId ??
				(req as any).user?.id ??
				null;
			// Skip health/readiness probes from the audit log — they generate high-frequency noise
			const skipPaths = ["/api/health", "/api/ready", "/api/boot-status"];
			if (skipPaths.includes(req.path)) return;
			logger.info("API_REQUEST", {
				event: "API_REQUEST",
				method: req.method,
				path: req.path,
				status: res.statusCode,
				latency_ms: latencyMs,
				user_id: userId,
				ip: req.ip,
				request_id: res.locals.requestId,
				trace_id: res.locals.traceId || (req as any).traceId,
				user_agent: req.get("user-agent")?.slice(0, 80),
			});
		});
		next();
	});

	// ── www → apex redirect ──────────────────────────────────────────────────
	app.use((req, res, next) => {
		const host = req.get("host") || "";
		if (host.toLowerCase().startsWith("www.")) {
			const newHost = host.substring(4);
			const protocol = req.get("x-forwarded-proto") || req.protocol || "https";
			return res.redirect(301, `${protocol}://${newHost}${req.originalUrl}`);
		}
		next();
	});

	// ── Request ID & W3C Distributed Tracing ──────────────────────────────
	app.use(distributedTracingMiddleware);
	app.use((req, res, next) => {
		const requestId =
			(req.headers["x-request-id"] as string | undefined) ?? randomUUID();
		res.locals.requestId = requestId;
		res.setHeader("X-Request-Id", requestId);
		next();
	});

	// ── Helmet — security headers (MUST be first middleware) ─────────────────
	const isProd = process.env.NODE_ENV === "production";
	app.use(
		helmet({
			// Content-Security-Policy
			contentSecurityPolicy: {
				directives: {
					defaultSrc: ["'self'"],
					scriptSrc: isProd
						? ["'self'", "https://sdk.cashfree.com", "https://gateway.smallcase.com"]
						: ["'self'", "'unsafe-inline'", "'unsafe-eval'", "https://sdk.cashfree.com", "https://gateway.smallcase.com"], // Vite HMR needs unsafe-inline/eval in dev
					styleSrc: [
						"'self'",
						"'unsafe-inline'",
						"https://fonts.googleapis.com",
					],
					fontSrc: ["'self'", "https://fonts.gstatic.com"],
					imgSrc: ["'self'", "data:", "https:"],
					connectSrc: [
						"'self'",
						"wss:",
						"https://*.fintekpro.com",
						"https://*.run.app",
						"https://*.googleapis.com",
						"https://*.cashfree.com",
						"https://*.phonepe.com",
						"https://*.smallcase.com",
					],
					frameSrc: ["'self'", "https://*.cashfree.com", "https://*.phonepe.com", "https://*.smallcase.com"],
					frameAncestors: ["'none'"], // blocks clickjacking
					objectSrc: ["'none'"],
					baseUri: ["'self'"],
					formAction: ["'self'", "https://*.cashfree.com", "https://*.phonepe.com"],
					upgradeInsecureRequests: isProd ? [] : null, // force HTTPS in prod
				},
			},
			// HTTP Strict Transport Security (2 years in prod)
			hsts: isProd
				? { maxAge: 63072000, includeSubDomains: true, preload: true }
				: false,
			// Prevent MIME-type sniffing
			noSniff: true,
			// Block iframe embedding
			frameguard: { action: "deny" },
			// Hide X-Powered-By: Express
			hidePoweredBy: true,
			// Referrer-Policy
			referrerPolicy: { policy: "strict-origin-when-cross-origin" },
			// Cross-domain policy & XSS filter
			permittedCrossDomainPolicies: { permittedPolicies: "none" },
			xssFilter: true,
		}),
	);

	// Explicit Permissions-Policy header (disable unused sensitive browser APIs)
	app.use((_req, res, next) => {
		res.setHeader(
			"Permissions-Policy",
			"camera=(), microphone=(), geolocation=(), payment=(), usb=()",
		);
		next();
	});

	// ── Health probe (before CORS so Cloud Run can reach it unauthenticated) ─
	app.get("/api/health", (_req, res) => {
		res.status(200).json({
			status: "ok",
			booting: !bootState.routesReady,
			timestamp: new Date().toISOString(),
			uptime: process.uptime(),
		});
	});

	// ── Deep readiness probe ───────────────────────────────────────────────────
	app.get("/api/ready", async (req, res) => {
		try {
			const { readinessCheck } = await import("../health-check");
			return readinessCheck(req, res);
		} catch (err: any) {
			return res.status(503).json({
				status: "unhealthy",
				error: err?.message || "Readiness probe failed",
			});
		}
	});

	// ── Cache-Control: no-store by default; short private SWR on non-PII catalog GETs ──
	// Prevents Firebase CDN from caching API responses or transient cold-start 404s,
	// while cutting repeat browser fetches for read-only market/catalog metadata.
	const PUBLIC_CATALOG_SWR_PREFIXES = [
		"/api/market-data/",
		"/api/screener/",
		"/api/bonds/catalog",
		"/api/mutual-funds/categories",
		"/api/consensus/",
		"/api/regulatory/frameworks",
	];
	app.use("/api", (req, res, next) => {
		const fullPath = `${req.baseUrl || ""}${req.path}`;
		const allowShortSwr =
			bootState.routesReady &&
			req.method === "GET" &&
			PUBLIC_CATALOG_SWR_PREFIXES.some(
				(prefix) => fullPath === prefix || fullPath.startsWith(prefix),
			);
		if (allowShortSwr) {
			res.setHeader("Cache-Control", "private, max-age=30, stale-while-revalidate=60");
		} else {
			res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
			res.setHeader("Pragma", "no-cache");
			res.setHeader("Expires", "0");
		}
		next();
	});

	// ── Boot-gate: return 503 for API calls before routes are registered ──────
	// During the ~8-15s window between port-open and registerRoutes() completing,
	// Express would otherwise return its default 404 "Cannot GET /api/..."
	// response — which browsers and CDNs can cache. This gate returns a proper
	// 503 + Retry-After so React Query backs off and retries (not a 404 that
	// triggers permanent error state).
	// Excluded: /api/health and /api/boot-status are always available.
	app.use("/api", (req, res, next) => {
		if (bootState.routesReady) return next();
		// Safe paths bypass the boot gate — must be registered BEFORE registerRoutes()
		// and must NOT require DB access. /api/version is static (APP_VERSION env var).
		const safePaths = [
			"/api/health",
			"/api/ready",
			"/api/boot-status",
			"/api/version",      // static, no DB — prevents 503 on frontend version check
		];
		if (safePaths.some((p) => req.path === p || req.originalUrl === p || req.originalUrl.startsWith(p + "?"))) return next();
		res.setHeader("Retry-After", "5");
		return res.status(503).json({
			success: false,
			message: "Server is initializing, please retry in a few seconds.",
			code: "BOOTING",
			retryable: true,
		});
	});

	// ── Body parsers ─────────────────────────────────────────────────────────
	// The `verify` callback captures the raw Buffer only on signed webhook/callback routes
	// so large JSON payloads (portfolio imports, AI copilot, bulk uploads) avoid doubling heap.
	app.use(
		express.json({
			limit: "10mb",
			verify: (req: any, _res, buf) => {
				const url = String(req.originalUrl || req.url || "").toLowerCase();
				if (
					url.includes("webhook") ||
					url.startsWith("/api/twilio") ||
					url.includes("/callback")
				) {
					req.rawBody = buf;
				}
			},
		}),
	);
	app.use(express.urlencoded({ extended: false, limit: "10mb" }));

	// ── CORS ─────────────────────────────────────────────────────────────────
	app.use(
		cors({
			origin: (origin, callback) => {
				if (isAllowedCorsOrigin(origin, getAllowedOrigins())) {
					callback(null, true);
				} else {
					logger.warn(
						`[CORS] Blocked request from unauthorized origin: ${origin}`,
					);
					callback(new Error("Not allowed by CORS"));
				}
			},
			credentials: true,
			methods: ["GET", "POST", "PUT", "DELETE", "PATCH", "OPTIONS"],
			allowedHeaders: [
				"Content-Type",
				"Authorization",
				"X-CSRF-Token",
				"X-Idempotency-Key",
				"X-Session-Id",
				"X-Requested-With",
				"Accept",
				"Origin",
			],
			exposedHeaders: ["X-CSRF-Token", "X-Idempotency-Key"],
			maxAge: 86400, // cache preflight for 24h
		}),
	);

	// ── Global rate limiter (DDoS backstop — 300 req/min per IP) ────────────
	app.use(globalLimiter);

	// ── Boot-status (public, after CORS) ─────────────────────────────────────
	app.get("/api/boot-status", (_req, res) => {
		res.json({
			ready: bootState.routesReady,
			error: bootState.error,
			version: APP_VERSION,
			timestamp: new Date().toISOString(),
		});
	});
}
