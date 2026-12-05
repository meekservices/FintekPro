import { Response } from "express";
import { AppError, normalizeError, getUserMessage } from "./errors";
import { v4 as uuidv4 } from "uuid";
import { APP_VERSION } from "../../shared/version";
import { getCurrentTraceContext } from "./trace-context";

export interface ApiSuccessResponse<T = any> {
	success: true;
	data: T;
	message?: string;
	meta: {
		timestamp: string;
		version: string;
		[key: string]: any;
	};
}

export interface ApiErrorResponse {
	success: false;
	error: string;
	error_code?: string;
	message?: string;
	code?: string;
	traceId?: string;
	retryable?: boolean;
	details?: any;
	meta: {
		timestamp: string;
		version: string;
		[key: string]: any;
	};
}

export type ApiResponse<T = any> = ApiSuccessResponse<T> | ApiErrorResponse;

export const apiResponse = {
	success<T>(
		res: Response,
		data: T,
		message?: string,
		statusCode: number = 200,
		metaExtra?: Record<string, any>,
	) {
		const response: ApiSuccessResponse<T> = {
			success: true,
			data,
			meta: {
				timestamp: new Date().toISOString(),
				version: APP_VERSION,
				...metaExtra,
			},
		};

		if (message) {
			response.message = message;
		}

		return res.status(statusCode).json(response);
	},

	error(
		res: Response,
		error: string | AppError,
		statusCode?: number,
		details?: any,
	) {
		const traceId =
			res.locals?.traceId || getCurrentTraceContext()?.traceId || uuidv4();
		const meta = {
			timestamp: new Date().toISOString(),
			version: APP_VERSION,
		};

		if (error instanceof AppError) {
			const response: ApiErrorResponse = {
				success: false,
				error: error.message,
				error_code: error.name,
				message: error.userMessage,
				code: error.name,
				traceId,
				retryable: error.status >= 500 || error.status === 429,
				details: error.context || details,
				meta,
			};

			return res.status(error.status).json(response);
		}

		const status = statusCode || 500;
		const errorCode =
			status === 400
				? "BAD_REQUEST"
				: status === 401
					? "UNAUTHORIZED"
					: status === 403
						? "FORBIDDEN"
						: status === 404
							? "NOT_FOUND"
							: status === 409
								? "CONFLICT"
								: status === 429
									? "RATE_LIMITED"
									: "INTERNAL_ERROR";

		const response: ApiErrorResponse = {
			success: false,
			error: typeof error === "string" ? error : (error as any)?.message || "Unknown error",
			error_code: errorCode,
			code: errorCode,
			message: getUserMessage(status),
			traceId,
			retryable: status >= 500 || status === 429,
			meta,
		};

		if (details) {
			response.details = details;
		}

		return res.status(status).json(response);
	},

	fromError(res: Response, error: unknown) {
		const appError = normalizeError(error);
		return this.error(res, appError);
	},

	created<T>(res: Response, data: T, message?: string) {
		return this.success(res, data, message, 201);
	},

	badRequest(res: Response, error: string, details?: any) {
		return this.error(res, error, 400, details);
	},

	unauthorized(res: Response, error: string = "Authentication required") {
		return this.error(res, error, 401);
	},

	forbidden(res: Response, error: string = "Access denied") {
		return this.error(res, error, 403);
	},

	notFound(res: Response, error: string = "Resource not found") {
		return this.error(res, error, 404);
	},

	serverError(
		res: Response,
		error: string = "Internal server error",
		details?: any,
	) {
		return this.error(res, error, 500, details);
	},
};

export const formatValidationErrors = (zodError: any): string => {
	if (zodError?.issues && Array.isArray(zodError.issues)) {
		return zodError.issues
			.map((issue: any) => `${issue.path.join(".")}: ${issue.message}`)
			.join(", ");
	}
	return "Validation failed";
};
