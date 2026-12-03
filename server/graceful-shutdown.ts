import { Server } from "http";
import type { Socket } from "net";
import { closePool } from "./db";
import { logger } from "./logger";

let isShuttingDown = false;

export function setupGracefulShutdown(
	server: Server,
	beforeShutdown?: () => void,
): void {
	const openSockets = new Set<Socket>();
	const activeRequests = new WeakMap<Socket, number>();

	server.on("connection", (socket: Socket) => {
		openSockets.add(socket);
		activeRequests.set(socket, 0);
		socket.once("close", () => {
			openSockets.delete(socket);
			activeRequests.delete(socket);
		});
	});

	server.on("request", (req, res) => {
		const socket = req.socket;
		if (!socket) return;
		activeRequests.set(socket, (activeRequests.get(socket) ?? 0) + 1);
		res.once("finish", () => {
			const count = Math.max(0, (activeRequests.get(socket) ?? 1) - 1);
			activeRequests.set(socket, count);
			if (isShuttingDown && count === 0) {
				socket.end();
			}
		});
	});

	const handleShutdown = async (signal: string) => {
		if (isShuttingDown) return;
		isShuttingDown = true;

		logger.info(
			`[Graceful Shutdown] Received ${signal} — stopping new connections and draining in-flight requests`,
		);

		// 1. Run any pre-shutdown hook
		if (beforeShutdown) {
			try {
				beforeShutdown();
			} catch (_) {
				/* best-effort */
			}
		}

		// 2. Stop accepting new connections and wait for active requests to finish draining
		const closePromise = new Promise<void>((resolve) => {
			try {
				server.close(() => resolve());
			} catch (_) {
				resolve();
			}
		});

		// End idle keep-alive sockets immediately without dropping active in-flight requests
		for (const socket of openSockets) {
			if ((activeRequests.get(socket) ?? 0) === 0) {
				try {
					socket.end();
				} catch (_) {
					/* best-effort */
				}
			}
		}

		// Wait up to 5s for active HTTP requests to complete before forcing remaining sockets closed
		await Promise.race([
			closePromise,
			new Promise<void>((resolve) => setTimeout(resolve, 5000)),
		]);

		for (const socket of openSockets) {
			try {
				socket.destroy();
			} catch (_) {
				/* best-effort */
			}
		}
		openSockets.clear();

		// 3. Flush audit buffers / close Redis if initialized, then close DB pool
		try {
			const { getSharedRedis } = await import("./utils/redis-client");
			const redis = await getSharedRedis().catch(() => null);
			if (redis?.isOpen) {
				await redis.quit().catch(() => {});
			}
		} catch (_) {
			/* best-effort */
		}

		try {
			await closePool();
		} catch (_) {
			/* best-effort */
		}

		logger.info("[Graceful Shutdown] Shutdown complete");
		process.exit(0);
	};

	// Safety net: if shutdown takes > 15s (Cloud Run SIGTERM -> SIGKILL is 10-30s), hard-exit
	const hardExit = () => {
		logger.error("[Graceful Shutdown] Hard exit after timeout");
		process.exit(1);
	};

	process.on("SIGTERM", () => {
		setTimeout(hardExit, 15000).unref();
		handleShutdown("SIGTERM");
	});
	process.on("SIGINT", () => {
		setTimeout(hardExit, 15000).unref();
		handleShutdown("SIGINT");
	});
}
