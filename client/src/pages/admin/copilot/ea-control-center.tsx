/**
 * Iris-EA Executive Assistant Control Center — /admin/copilot/ea
 * Unified Admin control plane for Iris-EA:
 *  - Google Workspace Gmail DWD health & inbox triage metrics
 *  - Meetings & appointments scheduling overview
 *  - Travel, hotel, cab, event ticket & client appointment booking queue
 *  - FASP-AI v1.0 guardrails: draft-only until Admin explicitly approves
 */
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";

type BookingType =
	| "flight"
	| "train"
	| "hotel"
	| "cab_transfer"
	| "client_appointment"
	| "executive_meeting"
	| "event_ticket";

const BOOKING_TYPES: Array<{ value: BookingType; label: string; icon: string }> = [
	{ value: "client_appointment", label: "Client Appointment", icon: "📅" },
	{ value: "executive_meeting", label: "Executive Meeting", icon: "🤝" },
	{ value: "flight", label: "Flight Ticket", icon: "✈️" },
	{ value: "train", label: "Train Ticket", icon: "🚆" },
	{ value: "hotel", label: "Hotel Reservation", icon: "🏨" },
	{ value: "cab_transfer", label: "Cab / Airport Transfer", icon: "🚖" },
	{ value: "event_ticket", label: "Conference / Event Pass", icon: "🎟️" },
];

const STATUS_BADGE: Record<string, { bg: string; color: string }> = {
	draft: { bg: "rgba(234,179,8,0.16)", color: "#facc15" },
	approved: { bg: "rgba(59,130,246,0.18)", color: "#60a5fa" },
	completed: { bg: "rgba(34,197,94,0.18)", color: "#4ade80" },
	closed: { bg: "rgba(239,68,68,0.16)", color: "#f87171" },
};

export default function IrisEaControlCenterPage() {
	const qc = useQueryClient();
	const [statusFilter, setStatusFilter] = useState("");
	const [submitting, setSubmitting] = useState(false);
	const [formError, setFormError] = useState<string | null>(null);
	const [formSuccess, setFormSuccess] = useState<string | null>(null);

	const [bookingType, setBookingType] = useState<BookingType>("client_appointment");
	const [title, setTitle] = useState("");
	const [travelerOrClient, setTravelerOrClient] = useState("");
	const [origin, setOrigin] = useState("");
	const [destination, setDestination] = useState("");
	const [scheduledDate, setScheduledDate] = useState(() => {
		const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
		return d.toISOString().slice(0, 16);
	});
	const [budgetInr, setBudgetInr] = useState("");
	const [attendeeEmails, setAttendeeEmails] = useState("");
	const [preferences, setPreferences] = useState("");
	const [priority, setPriority] = useState<"critical" | "high" | "medium" | "low">("medium");

	const { data: overviewRes } = useQuery({
		queryKey: ["iris-ea-overview"],
		queryFn: async () => {
			const r = await fetch("/api/admin/copilot/ea/overview");
			return r.json();
		},
		refetchInterval: 30_000,
	});

	const { data: bookingsRes, isLoading } = useQuery({
		queryKey: ["iris-ea-bookings", statusFilter],
		queryFn: async () => {
			const r = await fetch(
				`/api/admin/copilot/ea/bookings?limit=50${statusFilter ? `&status=${statusFilter}` : ""}`,
			);
			return r.json();
		},
		refetchInterval: 30_000,
	});

	const overview = overviewRes?.data;
	const metrics = overview?.metrics;
	const workspace = overview?.workspaceStatus;
	const bookings = bookingsRes?.data ?? [];

	async function handleCreateBooking(e: React.FormEvent) {
		e.preventDefault();
		setFormError(null);
		setFormSuccess(null);
		if (!title.trim() || !travelerOrClient.trim()) {
			setFormError("Title and Traveler/Client name are required.");
			return;
		}
		setSubmitting(true);
		try {
			const parsedAttendees = attendeeEmails
				.split(",")
				.map((s) => s.trim())
				.filter((s) => s.includes("@"));

			const resp = await fetch("/api/admin/copilot/ea/bookings", {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify({
					bookingType,
					title: title.trim(),
					travelerOrClient: travelerOrClient.trim(),
					origin: origin.trim() || undefined,
					destination: destination.trim() || undefined,
					scheduledDate: new Date(scheduledDate).toISOString(),
					budgetInr: budgetInr ? Number(budgetInr) : undefined,
					attendeeEmails: parsedAttendees.length ? parsedAttendees : undefined,
					preferences: preferences.trim() || undefined,
					priority,
				}),
			});
			const json = await resp.json().catch(() => ({}));
			if (!resp.ok || json?.success === false) {
				setFormError(json?.error?.message || `Failed (${resp.status})`);
				return;
			}
			setTitle("");
			setTravelerOrClient("");
			setOrigin("");
			setDestination("");
			setBudgetInr("");
			setAttendeeEmails("");
			setPreferences("");
			setFormSuccess(
				"Draft created in Iris-EA queue. Review checklist and approve to confirm.",
			);
			qc.invalidateQueries({ queryKey: ["iris-ea-bookings"] });
			qc.invalidateQueries({ queryKey: ["iris-ea-overview"] });
		} catch (err: any) {
			setFormError(err?.message || "Failed to create booking draft");
		} finally {
			setSubmitting(false);
		}
	}

	async function handleDecision(
		id: string,
		decision: "approve" | "complete" | "reject",
	) {
		await fetch(`/api/admin/copilot/ea/bookings/${id}/decision`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ decision }),
		});
		qc.invalidateQueries({ queryKey: ["iris-ea-bookings"] });
		qc.invalidateQueries({ queryKey: ["iris-ea-overview"] });
	}

	const inputStyle: React.CSSProperties = {
		width: "100%",
		background: "rgba(15,23,42,0.8)",
		border: "1px solid rgba(255,255,255,0.14)",
		borderRadius: 8,
		padding: "0.55rem 0.75rem",
		color: "#f8fafc",
		fontSize: "0.84rem",
		boxSizing: "border-box",
	};

	const labelStyle: React.CSSProperties = {
		display: "block",
		fontSize: "0.74rem",
		fontWeight: 600,
		color: "#94a3b8",
		marginBottom: "0.3rem",
	};

	return (
		<div
			style={{
				minHeight: "100vh",
				background: "linear-gradient(135deg, #0b1120, #172554 55%, #0f172a)",
				color: "#f1f5f9",
				fontFamily: "'Inter', sans-serif",
				padding: "1.5rem 2rem",
			}}
		>
			{/* Top Bar */}
			<div
				style={{
					display: "flex",
					justifyContent: "space-between",
					alignItems: "center",
					flexWrap: "wrap",
					gap: "1rem",
					marginBottom: "1.5rem",
				}}
			>
				<div>
					<div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
						<Link
							href="/admin/copilot"
							style={{
								color: "#94a3b8",
								textDecoration: "none",
								fontSize: "0.82rem",
							}}
						>
							← Copilot Hub
						</Link>
						<span
							style={{
								background: "rgba(56,189,248,0.18)",
								color: "#38bdf8",
								border: "1px solid rgba(56,189,248,0.35)",
								borderRadius: 999,
								padding: "0.18rem 0.65rem",
								fontSize: "0.7rem",
								fontWeight: 700,
							}}
						>
							IRIS-EA · FASP-AI v1.0
						</span>
					</div>
					<h1 style={{ margin: "0.4rem 0 0", fontSize: "1.65rem", fontWeight: 800 }}>
						Iris-EA Executive Assistant Control Center
					</h1>
					<p style={{ margin: "0.25rem 0 0", color: "#94a3b8", fontSize: "0.86rem" }}>
						Admin-controlled Gmail triage, 2-step approved replies, client appointments,
						meetings, and travel/ticket concierge.
					</p>
				</div>

				<div style={{ display: "flex", gap: "0.6rem", flexWrap: "wrap" }}>
					<Link
						href="/admin/copilot/email"
						style={{
							background: "#2563eb",
							color: "#fff",
							padding: "0.5rem 0.9rem",
							borderRadius: 8,
							textDecoration: "none",
							fontSize: "0.82rem",
							fontWeight: 600,
						}}
					>
						📧 Email Intelligence
					</Link>
					<Link
						href="/admin/copilot/meetings"
						style={{
							background: "#0d9488",
							color: "#fff",
							padding: "0.5rem 0.9rem",
							borderRadius: 8,
							textDecoration: "none",
							fontSize: "0.82rem",
							fontWeight: 600,
						}}
					>
						📅 Meetings
					</Link>
					<Link
						href="/admin/copilot/desk"
						style={{
							background: "#db2777",
							color: "#fff",
							padding: "0.5rem 0.9rem",
							borderRadius: 8,
							textDecoration: "none",
							fontSize: "0.82rem",
							fontWeight: 600,
						}}
					>
						🎫 Desk Tickets
					</Link>
					<Link
						href="/admin/ea-desk"
						style={{
							background: "rgba(255,255,255,0.08)",
							color: "#e2e8f0",
							padding: "0.5rem 0.9rem",
							borderRadius: 8,
							textDecoration: "none",
							fontSize: "0.82rem",
							fontWeight: 600,
							border: "1px solid rgba(255,255,255,0.14)",
						}}
					>
						🏛️ Executive Desk
					</Link>
				</div>
			</div>

			{/* Workspace DWD & Guardrail Banner */}
			<div
				style={{
					display: "flex",
					justifyContent: "space-between",
					alignItems: "center",
					flexWrap: "wrap",
					gap: "0.75rem",
					background: "rgba(255,255,255,0.04)",
					border: "1px solid rgba(255,255,255,0.1)",
					borderRadius: 12,
					padding: "0.85rem 1.15rem",
					marginBottom: "1.25rem",
					fontSize: "0.82rem",
				}}
			>
				<div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
					<span
						style={{
							color: workspace?.dwdConfigured ? "#4ade80" : "#facc15",
							fontWeight: 700,
						}}
					>
						{workspace?.dwdConfigured
							? "● Google Workspace Gmail DWD Connected"
							: "● Google Workspace DWD Setup Required"}
					</span>
					<span style={{ color: "#94a3b8" }}>
						Primary Admin: <strong style={{ color: "#e2e8f0" }}>{workspace?.defaultSenderEmail || "—"}</strong>
						{workspace?.secondaryAdminEmail && (
							<>
								{" · "}Secondary: <strong style={{ color: "#cbd5e1" }}>{workspace.secondaryAdminEmail}</strong>
							</>
						)}
					</span>
				</div>
				<div style={{ color: "#fbbf24", fontSize: "0.76rem" }}>
					🛡️ Guardrail Active: No auto-send emails or autonomous payments — 2-step Admin approval required.
				</div>
			</div>

			{/* Live Metrics Strip */}
			<div
				style={{
					display: "grid",
					gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
					gap: "0.85rem",
					marginBottom: "1.5rem",
				}}
			>
				{[
					{ label: "Pending Email Drafts", value: metrics?.pendingEmailDrafts ?? "—", accent: "#60a5fa" },
					{ label: "Urgent Emails", value: metrics?.urgentEmails ?? "—", accent: "#f87171" },
					{ label: "Sent Replies", value: metrics?.sentEmailReplies ?? "—", accent: "#4ade80" },
					{ label: "Draft Meetings", value: metrics?.draftMeetings ?? "—", accent: "#2dd4bf" },
					{ label: "Open Desk Tickets", value: metrics?.openDeskTickets ?? "—", accent: "#f472b6" },
					{ label: "Pending Bookings", value: metrics?.pendingConciergeBookings ?? "—", accent: "#facc15" },
				].map((kpi) => (
					<div
						key={kpi.label}
						style={{
							background: "rgba(255,255,255,0.04)",
							border: "1px solid rgba(255,255,255,0.08)",
							borderRadius: 12,
							padding: "0.9rem 1rem",
						}}
					>
						<div style={{ fontSize: "0.72rem", color: "#94a3b8", marginBottom: "0.35rem" }}>
							{kpi.label}
						</div>
						<div style={{ fontSize: "1.55rem", fontWeight: 800, color: kpi.accent }}>
							{kpi.value}
						</div>
					</div>
				))}
			</div>

			{/* Main 2-Column Workspace: Create Booking Draft + Approval Queue */}
			<div
				style={{
					display: "grid",
					gridTemplateColumns: "minmax(320px, 420px) 1fr",
					gap: "1.5rem",
					alignItems: "start",
				}}
			>
				{/* Left: New Travel / Ticket / Appointment Request */}
				<form
					onSubmit={handleCreateBooking}
					style={{
						background: "rgba(255,255,255,0.04)",
						border: "1px solid rgba(255,255,255,0.1)",
						borderRadius: 14,
						padding: "1.25rem",
					}}
				>
					<h2 style={{ margin: "0 0 0.25rem", fontSize: "1.05rem", fontWeight: 700 }}>
						New EA Booking / Appointment Draft
					</h2>
					<p style={{ margin: "0 0 1rem", fontSize: "0.76rem", color: "#94a3b8" }}>
						Iris-EA prepares the checklist and stages a calendar invite (for meetings) for your confirmation.
					</p>

					{formError && (
						<div
							style={{
								background: "rgba(239,68,68,0.15)",
								border: "1px solid rgba(239,68,68,0.35)",
								color: "#fca5a5",
								borderRadius: 8,
								padding: "0.6rem 0.75rem",
								fontSize: "0.78rem",
								marginBottom: "0.85rem",
							}}
						>
							{formError}
						</div>
					)}
					{formSuccess && (
						<div
							style={{
								background: "rgba(34,197,94,0.15)",
								border: "1px solid rgba(34,197,94,0.35)",
								color: "#86efac",
								borderRadius: 8,
								padding: "0.6rem 0.75rem",
								fontSize: "0.78rem",
								marginBottom: "0.85rem",
							}}
						>
							{formSuccess}
						</div>
					)}

					<div style={{ display: "grid", gap: "0.75rem" }}>
						<div>
							<label htmlFor="ea-booking-type" style={labelStyle}>Request Type</label>
							<select
								id="ea-booking-type"
								value={bookingType}
								onChange={(e) => setBookingType(e.target.value as BookingType)}
								style={inputStyle}
							>
								{BOOKING_TYPES.map((t) => (
									<option key={t.value} value={t.value}>
										{t.icon} {t.label}
									</option>
								))}
							</select>
						</div>

						<div>
							<label htmlFor="ea-title" style={labelStyle}>Title</label>
							<input
								id="ea-title"
								value={title}
								onChange={(e) => setTitle(e.target.value)}
								placeholder="e.g., Mumbai Flight for SEBI Review / Q3 Client Portfolio Call"
								style={inputStyle}
								required
							/>
						</div>

						<div>
							<label htmlFor="ea-traveler" style={labelStyle}>Traveler or Client Name</label>
							<input
								id="ea-traveler"
								value={travelerOrClient}
								onChange={(e) => setTravelerOrClient(e.target.value)}
								placeholder="e.g., Sangram Mohanty / Rajesh Sharma"
								style={inputStyle}
								required
							/>
						</div>

						<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
							<div>
								<label htmlFor="ea-origin" style={labelStyle}>Origin (optional)</label>
								<input
									id="ea-origin"
									value={origin}
									onChange={(e) => setOrigin(e.target.value)}
									placeholder="e.g., BLR"
									style={inputStyle}
								/>
							</div>
							<div>
								<label htmlFor="ea-destination" style={labelStyle}>Destination / Venue</label>
								<input
									id="ea-destination"
									value={destination}
									onChange={(e) => setDestination(e.target.value)}
									placeholder="e.g., BOM / Google Meet"
									style={inputStyle}
								/>
							</div>
						</div>

						<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
							<div>
								<label htmlFor="ea-scheduled-date" style={labelStyle}>Scheduled Date & Time</label>
								<input
									id="ea-scheduled-date"
									type="datetime-local"
									value={scheduledDate}
									onChange={(e) => setScheduledDate(e.target.value)}
									style={inputStyle}
									required
								/>
							</div>
							<div>
								<label htmlFor="ea-budget" style={labelStyle}>Budget Cap (INR)</label>
								<input
									id="ea-budget"
									type="number"
									min={0}
									value={budgetInr}
									onChange={(e) => setBudgetInr(e.target.value)}
									placeholder="e.g., 15000"
									style={inputStyle}
								/>
							</div>
						</div>

						<div>
							<label htmlFor="ea-attendees" style={labelStyle}>Attendee Emails (comma-separated)</label>
							<input
								id="ea-attendees"
								value={attendeeEmails}
								onChange={(e) => setAttendeeEmails(e.target.value)}
								placeholder="client@example.com, advisor@fintekpro.com"
								style={inputStyle}
							/>
						</div>

						<div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.6rem" }}>
							<div>
								<label htmlFor="ea-priority" style={labelStyle}>Priority</label>
								<select
									id="ea-priority"
									value={priority}
									onChange={(e) =>
										setPriority(e.target.value as "critical" | "high" | "medium" | "low")
									}
									style={inputStyle}
								>
									<option value="low">Low</option>
									<option value="medium">Medium</option>
									<option value="high">High</option>
									<option value="critical">Critical</option>
								</select>
							</div>
						</div>

						<div>
							<label htmlFor="ea-preferences" style={labelStyle}>Preferences / Notes</label>
							<textarea
								id="ea-preferences"
								rows={3}
								value={preferences}
								onChange={(e) => setPreferences(e.target.value)}
								placeholder="Aisle seat, refundable fare, GST invoice, or meeting agenda context..."
								style={inputStyle}
							/>
						</div>

						<button
							type="submit"
							disabled={submitting}
							style={{
								background: "linear-gradient(90deg, #2563eb, #0284c7)",
								color: "#fff",
								border: "none",
								borderRadius: 8,
								padding: "0.65rem 1rem",
								fontWeight: 700,
								fontSize: "0.86rem",
								cursor: submitting ? "not-allowed" : "pointer",
								opacity: submitting ? 0.7 : 1,
							}}
						>
							{submitting ? "Staging Draft..." : "+ Stage Iris-EA Draft"}
						</button>
					</div>
				</form>

				{/* Right: Concierge & Booking Queue */}
				<div
					style={{
						background: "rgba(255,255,255,0.04)",
						border: "1px solid rgba(255,255,255,0.1)",
						borderRadius: 14,
						padding: "1.25rem",
					}}
				>
					<div
						style={{
							display: "flex",
							justifyContent: "space-between",
							alignItems: "center",
							marginBottom: "1rem",
							flexWrap: "wrap",
							gap: "0.5rem",
						}}
					>
						<h2 style={{ margin: 0, fontSize: "1.05rem", fontWeight: 700 }}>
							Concierge, Travel & Appointment Queue ({bookings.length})
						</h2>
						<div style={{ display: "flex", gap: "0.4rem" }}>
							{["", "draft", "approved", "completed", "closed"].map((st) => (
								<button
									type="button"
									key={st || "all"}
									onClick={() => setStatusFilter(st)}
									style={{
										background:
											statusFilter === st ? "#3b82f6" : "rgba(255,255,255,0.06)",
										color: "#fff",
										border: "none",
										borderRadius: 6,
										padding: "0.3rem 0.65rem",
										fontSize: "0.74rem",
										cursor: "pointer",
										textTransform: "capitalize",
									}}
								>
									{st || "All"}
								</button>
							))}
						</div>
					</div>

					{isLoading ? (
						<div style={{ padding: "2rem", textAlign: "center", color: "#94a3b8" }}>
							Loading Iris-EA queue...
						</div>
					) : bookings.length === 0 ? (
						<div style={{ padding: "2.5rem", textAlign: "center", color: "#64748b" }}>
							No Iris-EA booking drafts yet. Use the form on the left to stage a flight,
							hotel, ticket, or client appointment.
						</div>
					) : (
						<div style={{ display: "grid", gap: "0.85rem" }}>
							{bookings.map((item: any) => {
								const meta =
									BOOKING_TYPES.find((t) => t.value === item.bookingType) ||
									BOOKING_TYPES[0];
								const badge = STATUS_BADGE[item.status] || STATUS_BADGE.draft;
								return (
									<div
										key={item.id}
										style={{
											background: "rgba(15,23,42,0.7)",
											border: "1px solid rgba(255,255,255,0.08)",
											borderRadius: 10,
											padding: "1rem",
										}}
									>
										<div
											style={{
												display: "flex",
												justifyContent: "space-between",
												alignItems: "flex-start",
												gap: "0.75rem",
											}}
										>
											<div>
												<div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
													<span>{meta.icon}</span>
													<strong style={{ fontSize: "0.92rem" }}>{item.title}</strong>
													<span
														style={{
															background: badge.bg,
															color: badge.color,
															padding: "0.12rem 0.5rem",
															borderRadius: 999,
															fontSize: "0.68rem",
															fontWeight: 700,
															textTransform: "uppercase",
														}}
													>
														{item.status}
													</span>
												</div>
												<div
													style={{
														fontSize: "0.78rem",
														color: "#94a3b8",
														marginTop: "0.3rem",
													}}
												>
													For: <strong style={{ color: "#e2e8f0" }}>{item.travelerOrClient}</strong>
													{item.origin || item.destination
														? ` · ${item.origin || "—"} → ${item.destination || "—"}`
														: ""}
													{" · "}
													{new Date(item.scheduledDate).toLocaleString("en-IN")}
													{item.budgetInr ? ` · Budget: ₹${item.budgetInr.toLocaleString("en-IN")}` : ""}
												</div>
											</div>

											<div style={{ display: "flex", gap: "0.45rem", flexShrink: 0 }}>
												{item.status === "draft" && (
													<button
														type="button"
														onClick={() => handleDecision(item.id, "approve")}
														style={{
															background: "#2563eb",
															color: "#fff",
															border: "none",
															borderRadius: 6,
															padding: "0.38rem 0.7rem",
															fontSize: "0.75rem",
															fontWeight: 600,
															cursor: "pointer",
														}}
													>
														✓ Approve
													</button>
												)}
												{(item.status === "draft" || item.status === "approved") && (
													<>
														<button
															type="button"
															onClick={() => handleDecision(item.id, "complete")}
															style={{
																background: "#16a34a",
																color: "#fff",
																border: "none",
																borderRadius: 6,
																padding: "0.38rem 0.7rem",
																fontSize: "0.75rem",
																fontWeight: 600,
																cursor: "pointer",
															}}
														>
															Mark Booked
														</button>
														<button
															type="button"
															onClick={() => handleDecision(item.id, "reject")}
															style={{
																background: "rgba(239,68,68,0.18)",
																color: "#f87171",
																border: "1px solid rgba(239,68,68,0.35)",
																borderRadius: 6,
																padding: "0.38rem 0.7rem",
																fontSize: "0.75rem",
																fontWeight: 600,
																cursor: "pointer",
															}}
														>
															Cancel
														</button>
													</>
												)}
											</div>
										</div>

										{item.checklist?.length > 0 && (
											<ul
												style={{
													margin: "0.65rem 0 0",
													paddingLeft: "1.15rem",
													fontSize: "0.76rem",
													color: "#cbd5e1",
													lineHeight: 1.6,
												}}
											>
												{item.checklist.map((step: string) => (
													<li key={step}>{step}</li>
												))}
											</ul>
										)}
									</div>
								);
							})}
						</div>
					)}
				</div>
			</div>
		</div>
	);
}
