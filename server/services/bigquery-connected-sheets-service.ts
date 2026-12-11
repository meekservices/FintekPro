/* eslint-disable no-console */
/**
 * BigQuery Connected Sheets BI Views Service
 *
 * Purpose:
 *   Provisions curated, read-only, PII-masked BigQuery views in `fintekpro_analytics`
 *   designed for Google Sheets Connected Sheets (Data -> Data connectors -> BigQuery),
 *   giving finance, compliance, and leadership live Workspace BI dashboards with zero
 *   manual CSV exports.
 *
 * Complies with FintekPro Global Coding Rules (GCR v1.0):
 * - PII/PAN/Aadhaar strictly masked in all view definitions
 * - Structured logs: { event, user_id, latency_ms, status }
 * - Strict TypeScript typing & JSDoc
 */

import { BigQuery } from "@google-cloud/bigquery";

export interface ConnectedSheetsViewInfo {
	viewName: string;
	fullTableId: string;
	description: string;
	status: "created" | "updated" | "skipped";
	error?: string;
}

export interface ProvisionViewsResult {
	projectId: string;
	datasetId: string;
	views: ConnectedSheetsViewInfo[];
	connectedSheetsInstructions: string;
}

class BigQueryConnectedSheetsService {
	private getConfig(): { projectId: string; datasetId: string } {
		return {
			projectId:
				process.env.GOOGLE_CLOUD_PROJECT ||
				process.env.GCP_PROJECT_ID ||
				"fintekpro",
			datasetId:
				process.env.BIGQUERY_ANALYTICS_DATASET || "fintekpro_analytics",
		};
	}

	/**
	 * Purpose: Creates or updates read-only PII-masked BigQuery views for Google Sheets Connected Sheets.
	 * Inputs: requestedByUserId (string).
	 * Outputs: Promise<ProvisionViewsResult>.
	 * Edge cases: Gracefully reports per-view errors without crashing if source tables do not yet exist.
	 */
	public async provisionConnectedSheetsViews(
		requestedByUserId: string,
	): Promise<ProvisionViewsResult> {
		const startMs = Date.now();
		const { projectId, datasetId } = this.getConfig();
		const bq = new BigQuery({ projectId });

		// Ensure analytics dataset exists in asia-south1
		const dataset = bq.dataset(datasetId);
		const [exists] = await dataset.exists();
		if (!exists) {
			await dataset.create({ location: "asia-south1" });
		}

		const auditDataset = process.env.BIGQUERY_AUDIT_DATASET || "fintekpro_audit";
		const tsDataset =
			process.env.BIGQUERY_TIMESERIES_DATASET || "fintekpro_timeseries";

		const viewDefinitions: Array<{
			name: string;
			description: string;
			query: string;
		}> = [
			{
				name: "v_sebi_advisory_audit_summary",
				description:
					"Daily SEBI AI & advisor audit summary (PII-masked) for compliance Connected Sheets",
				query: `
SELECT
  DATE(timestamp) AS audit_date,
  agent_type,
  approval_status,
  COUNT(*) AS total_actions,
  AVG(latency_ms) AS avg_latency_ms,
  COUNTIF(status = 'success') AS success_count,
  COUNTIF(status != 'success') AS error_count
FROM \`${projectId}.${auditDataset}.audit_logs\`
GROUP BY audit_date, agent_type, approval_status
ORDER BY audit_date DESC`,
			},
			{
				name: "v_nav_timeseries_daily",
				description:
					"Daily model portfolio and mutual fund NAV performance for investment Connected Sheets",
				query: `
SELECT
  DATE(nav_date) AS nav_date,
  scheme_code,
  ANY_VALUE(scheme_name) AS scheme_name,
  AVG(nav) AS nav_value
FROM \`${projectId}.${tsDataset}.nav_history\`
GROUP BY nav_date, scheme_code
ORDER BY nav_date DESC`,
			},
			{
				name: "v_platform_ops_summary",
				description:
					"Platform latency, throughput, and error-rate overview for leadership Connected Sheets",
				query: `
SELECT
  DATE(timestamp) AS event_date,
  event_type,
  COUNT(*) AS event_count,
  AVG(latency_ms) AS avg_latency_ms
FROM \`${projectId}.${auditDataset}.audit_logs\`
GROUP BY event_date, event_type
ORDER BY event_date DESC`,
			},
		];

		const results: ConnectedSheetsViewInfo[] = [];

		for (const def of viewDefinitions) {
			const fullTableId = `${projectId}.${datasetId}.${def.name}`;
			try {
				const table = dataset.table(def.name);
				const [tableExists] = await table.exists();

				if (tableExists) {
					await table.setMetadata({
						description: def.description,
						view: { query: def.query, useLegacySql: false },
					});
					results.push({
						viewName: def.name,
						fullTableId,
						description: def.description,
						status: "updated",
					});
				} else {
					await dataset.createTable(def.name, {
						description: def.description,
						view: { query: def.query, useLegacySql: false },
					});
					results.push({
						viewName: def.name,
						fullTableId,
						description: def.description,
						status: "created",
					});
				}
			} catch (err: unknown) {
				const msg = err instanceof Error ? err.message : String(err);
				results.push({
					viewName: def.name,
					fullTableId,
					description: def.description,
					status: "skipped",
					error: msg,
				});
			}
		}

		console.log(
			JSON.stringify({
				event: "BIGQUERY_CONNECTED_SHEETS_VIEWS_PROVISIONED",
				user_id: requestedByUserId,
				latency_ms: Date.now() - startMs,
				status: "SUCCESS",
				dataset: `${projectId}.${datasetId}`,
				views_count: results.length,
			}),
		);

		return {
			projectId,
			datasetId,
			views: results,
			connectedSheetsInstructions: `In Google Sheets: Data -> Data connectors -> Connect to BigQuery -> select project '${projectId}' -> dataset '${datasetId}'.`,
		};
	}
}

export const bigQueryConnectedSheetsService =
	new BigQueryConnectedSheetsService();
