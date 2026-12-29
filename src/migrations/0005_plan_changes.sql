-- Each change to a plan's row or its versions takes the next number of its account, so a page reads
-- only the plans that changed after the number it has (ADR 0053).
CREATE TABLE plan_changes (
  user_id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL
);

-- An account with plans starts at 1, so its devices can ask for changes at once.
INSERT INTO plan_changes (user_id, seq) SELECT DISTINCT user_id, 1 FROM plans WHERE user_id IS NOT NULL;

ALTER TABLE plans ADD COLUMN changed_seq INTEGER NOT NULL DEFAULT 0;

CREATE INDEX plans_user_changed ON plans (user_id, changed_seq);

-- Finds the few plans with an agent on them without reading the others.
CREATE INDEX plans_agent_connected ON plans (user_id) WHERE json_extract(meta, '$.agentConnected') = 1;

CREATE TRIGGER plans_added AFTER INSERT ON plans WHEN NEW.user_id IS NOT NULL
BEGIN
  INSERT INTO plan_changes (user_id, seq) VALUES (NEW.user_id, 1) ON CONFLICT (user_id) DO UPDATE SET seq = seq + 1;
  UPDATE plans SET changed_seq = (SELECT seq FROM plan_changes WHERE user_id = NEW.user_id) WHERE id = NEW.id;
END;

-- A connected agent renews its lease each minute, and a measurement that failed is noted on the row.
-- Neither shows on a page, so neither is a change.
CREATE TRIGGER plans_changed AFTER UPDATE OF user_id, title, mode, status, started_at, ended_at, heartbeat_at, meta ON plans
WHEN NEW.user_id IS NOT NULL AND (
  NEW.user_id IS NOT OLD.user_id OR NEW.title IS NOT OLD.title OR NEW.mode IS NOT OLD.mode OR NEW.status IS NOT OLD.status
  OR NEW.started_at IS NOT OLD.started_at OR NEW.ended_at IS NOT OLD.ended_at OR NEW.heartbeat_at IS NOT OLD.heartbeat_at
  OR json_remove(NEW.meta, '$.agentCheckedAt', '$.agentSeenAt', '$.versionBackfillFailedAt', '$.progressBackfillFailedAt', '$.stepsBackfillFailedAt')
    IS NOT json_remove(OLD.meta, '$.agentCheckedAt', '$.agentSeenAt', '$.versionBackfillFailedAt', '$.progressBackfillFailedAt', '$.stepsBackfillFailedAt')
)
BEGIN
  INSERT INTO plan_changes (user_id, seq) VALUES (NEW.user_id, 1) ON CONFLICT (user_id) DO UPDATE SET seq = seq + 1;
  UPDATE plans SET changed_seq = (SELECT seq FROM plan_changes WHERE user_id = NEW.user_id) WHERE id = NEW.id;
END;

CREATE TRIGGER plan_versions_added AFTER INSERT ON plan_versions
WHEN (SELECT user_id FROM plans WHERE id = NEW.plan_id) IS NOT NULL
BEGIN
  INSERT INTO plan_changes (user_id, seq) SELECT user_id, 1 FROM plans WHERE id = NEW.plan_id ON CONFLICT (user_id) DO UPDATE SET seq = seq + 1;
  UPDATE plans SET changed_seq = (SELECT c.seq FROM plan_changes c WHERE c.user_id = plans.user_id) WHERE id = NEW.plan_id;
END;
