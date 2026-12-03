import { describe, it, expect, vi } from "vitest";
import express from "express";
import type { Request, Response, NextFunction } from "express";
import { signSessionId, verifySignedSessionId } from "../auth-setup";
import { createCsrfProtection } from "../middleware/csrf";
import { requireMFA, markMFAVerified } from "../middleware/mfa-enforcement";
import { hasRole, isAdminUser, canAccessTargetUser } from "../middleware/auth";

function makeMockRes() {
  const res: any = {
    _status: 200,
    _body: null as unknown,
    _headers: {} as Record<string, string>,
    status(code: number) {
      this._status = code;
      return this;
    },
    json(body: unknown) {
      this._body = body;
      return this;
    },
    setHeader(k: string, v: string) {
      this._headers[k] = v;
    },
    getHeader(k: string) {
      return this._headers[k];
    },
  };
  return res;
}

describe("Phase 0 Security Lockdown", () => {
  describe("HMAC Session ID Verification (X-Session-ID)", () => {
    it("accepts a legitimately signed session ID", () => {
      const signed = signSessionId("sess-abc-123");
      expect(signed.startsWith("s:sess-abc-123.")).toBe(true);
      expect(verifySignedSessionId(signed)).toBe("sess-abc-123");
    });

    it("rejects unsigned s:<sid> values", () => {
      expect(verifySignedSessionId("s:sess-abc-123")).toBeNull();
    });

    it("rejects raw session IDs without s: prefix", () => {
      expect(verifySignedSessionId("sess-abc-123")).toBeNull();
    });

    it("rejects tampered signatures", () => {
      const signed = signSessionId("sess-abc-123");
      const tampered = signed.slice(0, -1) + (signed.endsWith("A") ? "B" : "A");
      expect(verifySignedSessionId(tampered)).toBeNull();
    });
  });

  describe("Fail-Closed CSRF Middleware", () => {
    const csrf = createCsrfProtection();

    it("blocks POST when session has no csrfToken", () => {
      const req = {
        method: "POST",
        path: "/orders",
        headers: {},
        session: { id: "sess-1" },
        get: () => "",
      } as unknown as Request;
      const res = makeMockRes();
      const next = vi.fn();

      csrf(req, res as Response, next);
      expect(res._status).toBe(403);
      expect((res._body as any).code).toBe("CSRF_TOKEN_REQUIRED");
      expect(next).not.toHaveBeenCalled();
    });

    it("blocks POST when X-CSRF-Token mismatches session token (no auto-heal bypass)", () => {
      const req = {
        method: "POST",
        path: "/orders",
        headers: { "x-csrf-token": "wrong-token" },
        session: { id: "sess-1", csrfToken: "real-token" },
        get: () => "",
      } as unknown as Request;
      const res = makeMockRes();
      const next = vi.fn();

      csrf(req, res as Response, next);
      expect(res._status).toBe(403);
      expect((res._body as any).code).toBe("CSRF_TOKEN_INVALID");
      expect(next).not.toHaveBeenCalled();
    });

    it("allows POST when X-CSRF-Token matches session token", () => {
      const req = {
        method: "POST",
        path: "/orders",
        headers: { "x-csrf-token": "real-token-123" },
        session: { id: "sess-1", csrfToken: "real-token-123" },
        get: () => "",
      } as unknown as Request;
      const res = makeMockRes();
      const next = vi.fn();

      csrf(req, res as Response, next);
      expect(next).toHaveBeenCalledOnce();
    });

    it("rejects X-Platform: mobile when session cookie is present or Bearer JWT is missing", () => {
      const reqNoBearer = {
        method: "POST",
        path: "/orders",
        headers: { "x-platform": "mobile" },
        session: { id: "sess-1", csrfToken: "real-token" },
        get: () => "",
      } as unknown as Request;
      const res1 = makeMockRes();
      const next1 = vi.fn();
      csrf(reqNoBearer, res1 as Response, next1);
      expect(res1._status).toBe(403);
      expect(next1).not.toHaveBeenCalled();

      const reqWithCookie = {
        method: "POST",
        path: "/orders",
        headers: {
          "x-platform": "mobile",
          authorization: "Bearer jwt-abc",
          cookie: "fintekpro.sid=s%3Aabc.sig",
        },
        session: { id: "sess-1", csrfToken: "real-token" },
        get: () => "",
      } as unknown as Request;
      const res2 = makeMockRes();
      const next2 = vi.fn();
      csrf(reqWithCookie, res2 as Response, next2);
      expect(res2._status).toBe(403);
      expect(next2).not.toHaveBeenCalled();
    });

    it("allows X-Platform: mobile with Bearer JWT and no session cookie", () => {
      const req = {
        method: "POST",
        path: "/orders",
        headers: { "x-platform": "mobile", authorization: "Bearer jwt-abc" },
        session: {},
        get: () => "",
      } as unknown as Request;
      const res = makeMockRes();
      const next = vi.fn();

      csrf(req, res as Response, next);
      expect(next).toHaveBeenCalledOnce();
    });
  });

  describe("MFA Enforcement & Role Normalization", () => {
    it("blocks super_admin and superadmin without MFA verification", () => {
      for (const role of ["superadmin", "super_admin", "admin"]) {
        const req = {
          baseUrl: "/api/admin",
          path: "/stats",
          method: "GET",
          user: { id: "u1", roles: [role] },
          session: {},
        } as unknown as Request;
        const res = makeMockRes();
        const next = vi.fn();

        requireMFA(req, res as Response, next);
        expect(res._status).toBe(403);
        expect((res._body as any).code).toBe("MFA_REQUIRED");
        expect(next).not.toHaveBeenCalled();
      }
    });

    it("allows superadmin after markMFAVerified(req)", () => {
      const req = {
        baseUrl: "/api/admin",
        path: "/stats",
        method: "GET",
        user: { id: "u1", roles: ["superadmin"] },
        session: {},
      } as unknown as Request;
      markMFAVerified(req);
      const res = makeMockRes();
      const next = vi.fn();

      requireMFA(req, res as Response, next);
      expect(next).toHaveBeenCalledOnce();
    });

    it("exempts /api/csrf-token correctly even when mounted at /api", () => {
      const req = {
        baseUrl: "/api",
        path: "/csrf-token",
        method: "GET",
        user: { id: "u1", roles: ["superadmin"] },
        session: {},
      } as unknown as Request;
      const res = makeMockRes();
      const next = vi.fn();

      requireMFA(req, res as Response, next);
      expect(next).toHaveBeenCalledOnce();
    });

    it("normalizes super_admin and enforces ownership checks", () => {
      expect(hasRole({ roles: ["super_admin"] }, ["superadmin"])).toBe(true);
      expect(isAdminUser({ roles: ["super_admin"] })).toBe(true);
      expect(canAccessTargetUser({ id: "u1", roles: ["client"] }, "u1")).toBe(true);
      expect(canAccessTargetUser({ id: "u1", roles: ["client"] }, "u2")).toBe(false);
      expect(canAccessTargetUser({ id: "a1", roles: ["admin"] }, "u2")).toBe(true);
    });
  });
});
