-- ============================================================
-- 060_seo_reports.sql — the AI agent's SEO Researcher results
--
-- The external agent (agent/) checks how a lead's business shows on
-- Google: a quick look while chatting, or deep research with a PDF and
-- a voice note. Each result is one row. A deep report goes to a team
-- reviewer on WhatsApp first ("OK 1234" / "NO 1234") and only then to
-- the lead.
--
-- Written only through /api/v1/agent/seo-reports (service role, scope
-- ai:agent). RLS lets account members read them in the dashboard.
--
-- Idempotent — safe to run multiple times.
-- ============================================================

CREATE TABLE IF NOT EXISTS seo_reports (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id      uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  contact_id      uuid NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  -- The lead chat it was made for; kept when the chat is deleted.
  conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL,
  depth           text NOT NULL CHECK (depth IN ('quick', 'deep')),
  status          text NOT NULL DEFAULT 'ready'
                  CHECK (status IN ('ready', 'in_review', 'sent', 'discarded', 'failed')),
  -- The Maps link or website researched.
  link            text NOT NULL,
  business_name   text,
  -- Matched by exact Google id / pin (true) or by name only (false).
  match_sure      boolean NOT NULL DEFAULT false,
  -- What the sales agent reads ("Business on Google").
  brief           text NOT NULL,
  -- The full research facts (positions, competitors, profile, website).
  data            jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Deep only: { headline, findings[], nextSteps[], voiceScript }.
  report_text     jsonb,
  credits         integer NOT NULL DEFAULT 0,
  cost_usd        numeric(10, 4) NOT NULL DEFAULT 0,
  -- Review: 4-digit code the reviewer replies with, and the stored files.
  review_code     text,
  pdf_path        text,
  voice_path      text,
  error           text,
  reviewed_at     timestamptz,
  sent_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS seo_reports_contact_idx
  ON seo_reports (account_id, contact_id, depth, created_at DESC);
CREATE INDEX IF NOT EXISTS seo_reports_status_idx
  ON seo_reports (account_id, status, created_at DESC);
-- One open review per code per account, so "OK 1234" is never ambiguous.
CREATE UNIQUE INDEX IF NOT EXISTS seo_reports_review_code_key
  ON seo_reports (account_id, review_code) WHERE status = 'in_review';

ALTER TABLE seo_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seo_reports_select ON seo_reports;
CREATE POLICY seo_reports_select ON seo_reports FOR SELECT
  USING (is_account_member(account_id));

-- No insert/update/delete policies: only the service role (the agent
-- bridge) writes. Team members can't change a report from the client.
REVOKE INSERT, UPDATE, DELETE ON TABLE seo_reports FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_seo_reports_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = public;

DROP TRIGGER IF EXISTS seo_reports_updated_at ON seo_reports;
CREATE TRIGGER seo_reports_updated_at
  BEFORE UPDATE ON seo_reports
  FOR EACH ROW EXECUTE FUNCTION public.update_seo_reports_updated_at();


-- Account-merge guard: an invited user whose own account holds SEO reports
-- must not have it deleted. Same function as 047, plus seo_reports.
CREATE OR REPLACE FUNCTION public.redeem_invitation(
  p_token_hash TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_id UUID := auth.uid();
  v_inv account_invitations%ROWTYPE;
  v_old_account_id UUID;
  v_old_account_owner UUID;
  v_has_other_members BOOLEAN;
  v_has_data BOOLEAN;
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv
  FROM account_invitations
  WHERE token_hash = p_token_hash
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invitation not found' USING ERRCODE = '22023';
  END IF;
  IF v_inv.accepted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Invitation has already been redeemed'
      USING ERRCODE = '22023';
  END IF;
  IF v_inv.expires_at <= NOW() THEN
    RAISE EXCEPTION 'Invitation has expired' USING ERRCODE = '22023';
  END IF;

  SELECT p.account_id, a.owner_user_id
  INTO v_old_account_id, v_old_account_owner
  FROM profiles p
  JOIN accounts a ON a.id = p.account_id
  WHERE p.user_id = v_caller_id
  FOR UPDATE OF p, a;

  IF v_old_account_id IS NULL THEN
    RAISE EXCEPTION 'Caller has no profile' USING ERRCODE = '42501';
  END IF;

  IF v_old_account_id = v_inv.account_id THEN
    RAISE EXCEPTION 'You are already a member of this account'
      USING ERRCODE = '23505';
  END IF;

  IF v_old_account_owner <> v_caller_id THEN
    RAISE EXCEPTION 'You are already in a shared account; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM profiles
    WHERE account_id = v_old_account_id
      AND user_id <> v_caller_id
  ) INTO v_has_other_members;

  IF v_has_other_members THEN
    RAISE EXCEPTION 'Your account has other members; remove them or transfer ownership before joining another account'
      USING ERRCODE = '23505';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM contacts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM conversations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM broadcasts WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automations WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_logs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM automation_pending_executions WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flows WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM flow_runs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM pipelines WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM deals WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM message_templates WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM tags WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM custom_fields WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM contact_notes WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM whatsapp_config WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM api_keys WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM webhook_endpoints WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM quick_replies WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM notifications WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_configs WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_documents WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_knowledge_chunks WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM ai_usage_log WHERE account_id = v_old_account_id
    UNION ALL SELECT 1 FROM seo_reports WHERE account_id = v_old_account_id
    LIMIT 1
  ) INTO v_has_data;

  IF v_has_data THEN
    RAISE EXCEPTION 'Your account already contains data; sign up with a different email to join this one'
      USING ERRCODE = '23505';
  END IF;

  UPDATE profiles
  SET account_id = v_inv.account_id,
      account_role = v_inv.role
  WHERE user_id = v_caller_id;

  UPDATE account_invitations
  SET accepted_at = NOW(),
      accepted_by_user_id = v_caller_id
  WHERE id = v_inv.id;

  DELETE FROM accounts WHERE id = v_old_account_id;

  RETURN v_inv.account_id;
END;
$$;

ALTER FUNCTION public.redeem_invitation(TEXT) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.redeem_invitation(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.redeem_invitation(TEXT) TO authenticated;
