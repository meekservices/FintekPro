import { AsyncLocalStorage } from "async_hooks";

export interface TraceContext {
	traceId: string;
	spanId: string;
	parentSpanId?: string;
	traceFlags: string;
}

export const traceContextStorage = new AsyncLocalStorage<TraceContext>();

export function getCurrentTraceContext(): TraceContext | undefined {
	return traceContextStorage.getStore();
}
