import { Request, Response, NextFunction } from "express";

function normalizeRoleName(role: string): string {
	return role === "super_admin" ? "superadmin" : role;
}

export const hasRole = (user: any, requiredRoles: string[]): boolean => {
	if (!user) return false;

	const rawRoles: string[] = user.roles || (user.role ? [user.role] : []);
	const userRoles = rawRoles.map(normalizeRoleName);
	const normalizedRequired = requiredRoles.map(normalizeRoleName);
	return normalizedRequired.some((role) => userRoles.includes(role));
};

export const isAdminUser = (user: any): boolean =>
	hasRole(user, ["admin", "superadmin", "master_agent"]);

export const canAccessTargetUser = (user: any, targetUserId: string): boolean => {
	if (!user || !targetUserId) return false;
	return String(user.id) === String(targetUserId) || isAdminUser(user);
};

export const requireAgent = async (
	req: any,
	res: Response,
	next: NextFunction,
) => {
	if (!req.user) {
		return res.status(401).json({ message: "Authentication required" });
	}

	if (!hasRole(req.user, ["agent", "master_agent", "partner", "admin", "superadmin"])) {
		return res
			.status(403)
			.json({ message: "Agent, partner, or admin access required" });
	}

	next();
};

export const requireClientOrHigher = async (
	req: any,
	res: Response,
	next: NextFunction,
) => {
	if (!req.user) {
		return res.status(401).json({ message: "Authentication required" });
	}

	if (
		!hasRole(req.user, [
			"user",
			"client",
			"business_client",
			"agent",
			"partner",
			"admin",
			"superadmin",
		])
	) {
		return res.status(403).json({ message: "Client access required" });
	}

	next();
};

export const requireAdmin = async (
	req: any,
	res: Response,
	next: NextFunction,
) => {
	if (!req.user) {
		return res.status(401).json({ message: "Authentication required" });
	}

	if (!hasRole(req.user, ["admin", "superadmin"])) {
		return res.status(403).json({ message: "Admin access required" });
	}

	next();
};

export const requireAuth = async (
	req: any,
	res: Response,
	next: NextFunction,
) => {
	if (!req.user) {
		return res.status(401).json({ message: "Authentication required" });
	}
	next();
};
