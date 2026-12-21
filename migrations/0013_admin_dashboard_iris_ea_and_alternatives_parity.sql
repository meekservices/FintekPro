-- Migration 0013: Admin Copilot / IRIS-EA Tables, Alternatives (AIF/PMS) Schema Parity & golden_prices.isin Width
-- Idempotent expand-only migration executed by fintekpro-schema-repairs prior to Cloud Run traffic switch.
-- Uses CREATE TABLE IF NOT EXISTS / ALTER TABLE ... ADD COLUMN IF NOT EXISTS (no destructive drops, no ON CONFLICT on non-unique columns).

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Admin Copilot / IRIS-EA Tables (shared/schema/admin-copilot.ts)
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS ai_email_classifications (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  zoho_mail_id VARCHAR,
  zoho_folder_id VARCHAR,
  connection_id VARCHAR,
  sender_email VARCHAR NOT NULL,
  sender_name VARCHAR,
  subject TEXT,
  received_at TIMESTAMP,
  category VARCHAR NOT NULL,
  urgency VARCHAR DEFAULT 'medium',
  intent TEXT,
  client_name VARCHAR,
  product_interest VARCHAR,
  action_required TEXT,
  draft_reply TEXT,
  draft_reply_status VARCHAR DEFAULT 'draft',
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  sent_at TIMESTAMP,
  rejection_reason TEXT,
  linked_task_id VARCHAR,
  linked_proposal_id VARCHAR,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_email_class_approval_status ON ai_email_classifications (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_email_class_zoho_mail_id ON ai_email_classifications (zoho_mail_id);
CREATE INDEX IF NOT EXISTS idx_ai_email_class_created_at ON ai_email_classifications (created_at);

CREATE TABLE IF NOT EXISTS ai_admin_tasks (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  source VARCHAR NOT NULL,
  priority VARCHAR DEFAULT 'medium',
  status VARCHAR DEFAULT 'draft',
  assigned_to_role VARCHAR,
  assigned_to_user_id VARCHAR,
  due_date TIMESTAMP,
  linked_email_id VARCHAR,
  linked_crm_lead_id VARCHAR,
  linked_ticket_id VARCHAR,
  linked_proposal_id VARCHAR,
  linked_meeting_id VARCHAR,
  linked_invoice_id VARCHAR,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  created_by_ai BOOLEAN DEFAULT true,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  completed_by VARCHAR,
  completed_at TIMESTAMP,
  notes TEXT,
  source_meta JSONB,
  created_by VARCHAR,
  source_label VARCHAR DEFAULT 'api',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_admin_tasks_status ON ai_admin_tasks (status);
CREATE INDEX IF NOT EXISTS idx_ai_admin_tasks_approval_status ON ai_admin_tasks (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_admin_tasks_created_at ON ai_admin_tasks (created_at);

CREATE TABLE IF NOT EXISTS ai_crm_lead_actions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  zoho_lead_id VARCHAR,
  zoho_contact_id VARCHAR,
  connection_id VARCHAR,
  lead_name VARCHAR,
  lead_email VARCHAR,
  lead_phone VARCHAR,
  company VARCHAR,
  product_interest VARCHAR,
  territory VARCHAR,
  deal_value DECIMAL(15, 2),
  current_stage VARCHAR,
  recommended_stage VARCHAR,
  intent_score REAL,
  next_best_action TEXT,
  intelligence_summary TEXT,
  routing_recommendation JSONB,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  synced_at TIMESTAMP DEFAULT NOW(),
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_crm_lead_actions_approval_status ON ai_crm_lead_actions (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_crm_lead_actions_created_at ON ai_crm_lead_actions (created_at);

CREATE TABLE IF NOT EXISTS ai_desk_ticket_actions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  zoho_ticket_id VARCHAR,
  zoho_department VARCHAR,
  connection_id VARCHAR,
  subject TEXT,
  contact_name VARCHAR,
  contact_email VARCHAR,
  ticket_status VARCHAR,
  priority VARCHAR,
  created_in_zoho TIMESTAMP,
  due_date TIMESTAMP,
  category VARCHAR,
  is_complaint BOOLEAN DEFAULT false,
  is_high_risk BOOLEAN DEFAULT false,
  sla_breach BOOLEAN DEFAULT false,
  sla_breach_risk_pct REAL,
  escalation_reason TEXT,
  draft_response TEXT,
  draft_response_status VARCHAR DEFAULT 'draft',
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  synced_at TIMESTAMP DEFAULT NOW(),
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_desk_ticket_actions_zoho_ticket_id ON ai_desk_ticket_actions (zoho_ticket_id);
CREATE INDEX IF NOT EXISTS idx_ai_desk_ticket_actions_approval_status ON ai_desk_ticket_actions (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_desk_ticket_actions_created_at ON ai_desk_ticket_actions (created_at);

CREATE TABLE IF NOT EXISTS ai_proposal_drafts (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  investor_name VARCHAR NOT NULL,
  investor_email VARCHAR,
  investor_user_id VARCHAR,
  amount DECIMAL(15, 2),
  risk_profile VARCHAR,
  investment_horizon VARCHAR,
  tax_status VARCHAR,
  liquidity_need VARCHAR,
  existing_holdings JSONB,
  product_universe JSONB,
  product_type VARCHAR NOT NULL,
  executive_summary TEXT,
  asset_allocation JSONB,
  product_recommendation JSONB,
  expected_return_range VARCHAR,
  risk_assessment TEXT,
  liquidity_analysis TEXT,
  taxation_note TEXT,
  suitability_note TEXT,
  disclaimer TEXT,
  pdf_url VARCHAR,
  pdf_bucket VARCHAR,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  sent_to_client BOOLEAN DEFAULT false,
  sent_at TIMESTAMP,
  rejection_reason TEXT,
  linked_crm_lead_id VARCHAR,
  requested_by VARCHAR,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_proposal_drafts_approval_status ON ai_proposal_drafts (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_proposal_drafts_created_at ON ai_proposal_drafts (created_at);

CREATE TABLE IF NOT EXISTS ai_bi_reports (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  report_date TIMESTAMP NOT NULL,
  report_type VARCHAR DEFAULT 'daily',
  summary JSONB NOT NULL,
  nl_answers JSONB,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  data_source VARCHAR DEFAULT 'cloud_sql',
  generated_by VARCHAR,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_bi_reports_created_at ON ai_bi_reports (created_at);

CREATE TABLE IF NOT EXISTS ai_admin_approvals (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_type VARCHAR NOT NULL,
  entity_id VARCHAR NOT NULL,
  entity_type VARCHAR NOT NULL,
  action VARCHAR NOT NULL,
  admin_id VARCHAR NOT NULL,
  admin_role VARCHAR,
  edited_content JSONB,
  result_entity_id VARCHAR,
  result_entity_type VARCHAR,
  notes TEXT,
  confirmation_token VARCHAR,
  confirmed_at TIMESTAMP,
  source VARCHAR DEFAULT 'admin',
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_admin_approvals_created_at ON ai_admin_approvals (created_at);

CREATE TABLE IF NOT EXISTS ai_compliance_alerts (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_type VARCHAR NOT NULL,
  severity VARCHAR DEFAULT 'high',
  title TEXT NOT NULL,
  detail TEXT,
  agent_type VARCHAR,
  entity_id VARCHAR,
  entity_type VARCHAR,
  status VARCHAR DEFAULT 'open',
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  resolved_by VARCHAR,
  resolved_at TIMESTAMP,
  resolution TEXT,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_compliance_alerts_status ON ai_compliance_alerts (status);
CREATE INDEX IF NOT EXISTS idx_ai_compliance_alerts_created_at ON ai_compliance_alerts (created_at);

CREATE TABLE IF NOT EXISTS admin_ai_audit_logs (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id VARCHAR,
  user_role VARCHAR,
  agent_type VARCHAR NOT NULL,
  agent_action VARCHAR NOT NULL,
  entity_id VARCHAR,
  entity_type VARCHAR,
  input_context JSONB,
  output_summary TEXT,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  approval_status VARCHAR,
  approving_admin VARCHAR,
  external_api_called BOOLEAN DEFAULT false,
  external_service VARCHAR,
  external_call_status VARCHAR,
  external_call_ms INTEGER,
  latency_ms INTEGER,
  status VARCHAR DEFAULT 'success',
  error_code VARCHAR,
  error_message TEXT,
  retryable BOOLEAN DEFAULT false,
  source VARCHAR DEFAULT 'api',
  timestamp TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_admin_ai_audit_logs_timestamp ON admin_ai_audit_logs (timestamp);

CREATE TABLE IF NOT EXISTS ai_books_finance_actions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id VARCHAR,
  zoho_books_org_id VARCHAR,
  action_type VARCHAR NOT NULL,
  summary TEXT,
  data_scope JSONB,
  result JSONB,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  triggered_by VARCHAR,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_books_finance_actions_approval_status ON ai_books_finance_actions (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_books_finance_actions_created_at ON ai_books_finance_actions (created_at);

CREATE TABLE IF NOT EXISTS ai_invoice_drafts (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id VARCHAR,
  zoho_books_org_id VARCHAR,
  zoho_crm_deal_id VARCHAR,
  zoho_customer_id VARCHAR,
  customer_name VARCHAR NOT NULL,
  customer_email VARCHAR,
  customer_gstin VARCHAR,
  invoice_date TIMESTAMP,
  due_date TIMESTAMP,
  currency VARCHAR DEFAULT 'INR',
  line_items JSONB NOT NULL,
  subtotal DECIMAL(15, 2),
  tax_amount DECIMAL(15, 2),
  total_amount DECIMAL(15, 2),
  gst_breakdown JSONB,
  notes TEXT,
  terms TEXT,
  issued_to_zoho_books BOOLEAN DEFAULT false,
  zoho_books_invoice_id VARCHAR,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  rejection_reason TEXT,
  requested_by VARCHAR,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_invoice_drafts_approval_status ON ai_invoice_drafts (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_invoice_drafts_created_at ON ai_invoice_drafts (created_at);

CREATE TABLE IF NOT EXISTS ai_payout_suggestions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id VARCHAR,
  zoho_books_org_id VARCHAR,
  recipient_type VARCHAR NOT NULL,
  recipient_id VARCHAR,
  recipient_name VARCHAR,
  period_start TIMESTAMP NOT NULL,
  period_end TIMESTAMP NOT NULL,
  brokerage_amount DECIMAL(15, 2),
  trail_amount DECIMAL(15, 2),
  incentive_amount DECIMAL(15, 2),
  tds_deducted DECIMAL(15, 2),
  net_payable DECIMAL(15, 2),
  breakdown JSONB,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_payout_suggestions_approval_status ON ai_payout_suggestions (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_payout_suggestions_created_at ON ai_payout_suggestions (created_at);

CREATE TABLE IF NOT EXISTS ai_revenue_reconciliation (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id VARCHAR,
  zoho_books_org_id VARCHAR,
  period_start TIMESTAMP NOT NULL,
  period_end TIMESTAMP NOT NULL,
  report_type VARCHAR DEFAULT 'monthly',
  expected_revenue_crm DECIMAL(15, 2),
  received_revenue_books DECIMAL(15, 2),
  outstanding_receivable DECIMAL(15, 2),
  delta DECIMAL(15, 2),
  delta_percent REAL,
  has_mismatch BOOLEAN DEFAULT false,
  mismatch_details JSONB,
  flagged_items JSONB,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  reviewed_by VARCHAR,
  reviewed_at TIMESTAMP,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_revenue_reconciliation_approval_status ON ai_revenue_reconciliation (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_revenue_reconciliation_created_at ON ai_revenue_reconciliation (created_at);

CREATE TABLE IF NOT EXISTS ai_meeting_actions (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  connection_id VARCHAR,
  zoho_meeting_id VARCHAR,
  meeting_type VARCHAR NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  scheduled_at TIMESTAMP,
  duration_min INTEGER DEFAULT 60,
  timezone VARCHAR DEFAULT 'Asia/Kolkata',
  host_email VARCHAR,
  attendees JSONB,
  linked_crm_lead_id VARCHAR,
  linked_ticket_id VARCHAR,
  linked_proposal_id VARCHAR,
  meeting_status VARCHAR DEFAULT 'draft',
  joining_link VARCHAR,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  invite_sent_at TIMESTAMP,
  requested_by VARCHAR,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_meeting_actions_approval_status ON ai_meeting_actions (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_meeting_actions_created_at ON ai_meeting_actions (created_at);

CREATE TABLE IF NOT EXISTS ai_meeting_notes (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_action_id VARCHAR,
  zoho_meeting_id VARCHAR,
  attendees_present JSONB,
  attendees_absent JSONB,
  no_show_count INTEGER DEFAULT 0,
  actual_duration_min INTEGER,
  summary TEXT,
  key_decisions JSONB,
  action_items JSONB,
  next_steps TEXT,
  compliance_note TEXT,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  is_compliance_sensitive BOOLEAN DEFAULT false,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_meeting_notes_approval_status ON ai_meeting_notes (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_meeting_notes_created_at ON ai_meeting_notes (created_at);

CREATE TABLE IF NOT EXISTS ai_meeting_followups (
  id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_notes_id VARCHAR,
  meeting_action_id VARCHAR,
  task_title TEXT NOT NULL,
  task_description TEXT,
  assigned_to_role VARCHAR,
  assigned_to_user_id VARCHAR,
  due_date TIMESTAMP,
  priority VARCHAR DEFAULT 'medium',
  converted_to_task_id VARCHAR,
  converted_at TIMESTAMP,
  confidence_score REAL,
  model_version VARCHAR DEFAULT 'gemini-2.0-flash',
  generated_at TIMESTAMP DEFAULT NOW(),
  audit_id VARCHAR,
  approval_status VARCHAR DEFAULT 'draft',
  approved_by VARCHAR,
  approved_at TIMESTAMP,
  source VARCHAR DEFAULT 'ai',
  created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_ai_meeting_followups_approval_status ON ai_meeting_followups (approval_status);
CREATE INDEX IF NOT EXISTS idx_ai_meeting_followups_created_at ON ai_meeting_followups (created_at);

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Full Schema Parity for aif_master (shared/schema/ai.ts)
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS fund_house_name TEXT;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS sponsor TEXT;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS style TEXT;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS min_investment DECIMAL(15, 2) DEFAULT 10000000;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS lock_in TEXT;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS liquidity_frequency TEXT;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS benchmark TEXT;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS fund_status TEXT DEFAULT 'active';
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT false;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS nav_frequency TEXT DEFAULT 'MONTHLY';
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS latest_nav DECIMAL(15, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS last_nav_date DATE;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS aum DECIMAL(20, 2);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS return_1m DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS return_3m DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS return_6m DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS return_1y DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS return_3y DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS return_5y DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS return_since_inception DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS volatility DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS max_drawdown DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS sharpe_ratio DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS sortino_ratio DECIMAL(8, 4);
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS risk_score INTEGER;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS inception_date DATE;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS investment_objective TEXT;
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW();
ALTER TABLE aif_master ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Full Schema Parity for pms_master (shared/schema/products.ts)
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS strategy TEXT;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS amc_name TEXT;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS style TEXT;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS min_investment DECIMAL(15, 2) DEFAULT 5000000;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS benchmark TEXT;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS is_published BOOLEAN DEFAULT false;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS nav_frequency TEXT DEFAULT 'MONTHLY';
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS latest_nav DECIMAL(15, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS last_nav_date DATE;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS aum DECIMAL(20, 2);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS return_1m DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS return_3m DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS return_6m DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS return_1y DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS return_3y DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS return_5y DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS return_since_inception DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS volatility DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS max_drawdown DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS sharpe_ratio DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS sortino_ratio DECIMAL(8, 4);
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS risk_score INTEGER;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS inception_date DATE;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS description TEXT;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS investment_objective TEXT;
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW();
ALTER TABLE pms_master ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP DEFAULT NOW();

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Widen golden_prices.isin to VARCHAR(40) for NCDEX_CASTORSEED_SPOT (21 chars)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'golden_prices'
      AND column_name = 'isin'
      AND character_maximum_length IS NOT NULL
      AND character_maximum_length < 40
  ) THEN
    ALTER TABLE golden_prices ALTER COLUMN isin TYPE VARCHAR(40);
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Append-only RIA Escalation Records (shared/schema/ai.ts)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ai_advisory_ria_escalations (
  id SERIAL PRIMARY KEY,
  decision_id VARCHAR(255) NOT NULL,
  action VARCHAR(50) NOT NULL DEFAULT 'DOWNGRADED',
  reason TEXT NOT NULL,
  escalated_by VARCHAR(255) NOT NULL,
  source VARCHAR(50) NOT NULL DEFAULT 'api',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ai_adv_ria_esc_decision ON ai_advisory_ria_escalations (decision_id);
CREATE INDEX IF NOT EXISTS idx_ai_adv_ria_esc_created ON ai_advisory_ria_escalations (created_at DESC);
