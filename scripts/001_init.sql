CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  password_hash TEXT,
  role_id BIGINT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  oidc_subject TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS roles (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS permissions (
  key TEXT PRIMARY KEY,
  description TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_key TEXT NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY(role_id, permission_key)
);
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_id_fkey;
ALTER TABLE users ADD CONSTRAINT users_role_id_fkey FOREIGN KEY(role_id) REFERENCES roles(id);
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_by BIGINT REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payment_messages (
  id BIGSERIAL PRIMARY KEY,
  label TEXT NOT NULL,
  message TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_selected BOOLEAN NOT NULL DEFAULT FALSE,
  created_by BIGINT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS one_selected_payment_message ON payment_messages(is_selected) WHERE is_selected = TRUE;
CREATE TABLE IF NOT EXISTS payment_devices (
  id BIGSERIAL PRIMARY KEY,
  device_name TEXT NOT NULL,
  device_id TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  provider_allowlist TEXT[] NOT NULL DEFAULT ARRAY['GCash','Maya'],
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_seen_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payment_transactions (
  id BIGSERIAL PRIMARY KEY,
  mesina_reference TEXT NOT NULL UNIQUE DEFAULT ('MPG-' || upper(encode(gen_random_bytes(8),'hex'))),
  provider TEXT NOT NULL,
  provider_reference TEXT,
  amount NUMERIC(14,2) NOT NULL CHECK(amount > 0),
  currency CHAR(3) NOT NULL DEFAULT 'PHP',
  sender_name TEXT,
  sender_phone TEXT,
  payment_message TEXT NOT NULL DEFAULT '',
  transaction_at TIMESTAMPTZ,
  first_observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ,
  verification_status TEXT NOT NULL DEFAULT 'Pending Verification'
    CHECK(verification_status IN ('Pending Verification','Verified','Requires Review','Rejected','Duplicate')),
  verification_note TEXT,
  raw_first_notification JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS unique_provider_reference
ON payment_transactions(provider,provider_reference)
WHERE provider_reference IS NOT NULL AND provider_reference <> '';
CREATE TABLE IF NOT EXISTS payment_observations (
  id BIGSERIAL PRIMARY KEY,
  transaction_id BIGINT NOT NULL REFERENCES payment_transactions(id) ON DELETE CASCADE,
  device_id BIGINT REFERENCES payment_devices(id),
  observation_fingerprint TEXT NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  raw_notification JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE(transaction_id, observation_fingerprint)
);
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id BIGINT REFERENCES users(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notifications (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL,
  transaction_id BIGINT REFERENCES payment_transactions(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_date ON payment_transactions(first_observed_at DESC);
CREATE INDEX IF NOT EXISTS idx_payment_transactions_status ON payment_transactions(verification_status);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON notifications(read_at,created_at DESC);

INSERT INTO roles(name,description,is_system) VALUES
 ('Super Admin','Protected system owner role',TRUE),
 ('Admin','Operational administration',TRUE),
 ('Payment Operator','Payment operations',TRUE),
 ('Auditor','Read-only audit access',TRUE)
ON CONFLICT(name) DO NOTHING;

INSERT INTO permissions(key,description) VALUES
 ('dashboard.view','View dashboard'),
 ('transactions.view','View payment history'),
 ('transactions.initiate','Initiate payment workflow'),
 ('transactions.verify','Verify transactions'),
 ('transactions.reject','Reject transactions'),
 ('messages.manage','Manage payment messages'),
 ('devices.manage','Manage payment devices'),
 ('users.manage','Manage users'),
 ('roles.manage','Manage roles and permissions'),
 ('branding.manage','Manage application branding'),
 ('accounts.manage','Manage personal payment account records'),
 ('settings.manage','Manage system settings'),
 ('reports.export','Export reports'),
 ('audit.view','View audit history')
ON CONFLICT(key) DO NOTHING;

-- Initial safe role defaults; Super Admin bypasses permission checks in application logic.
INSERT INTO role_permissions(role_id,permission_key)
SELECT r.id,p.key FROM roles r CROSS JOIN permissions p
WHERE r.name='Admin' AND p.key IN ('dashboard.view','transactions.view','transactions.verify','transactions.reject','messages.manage','devices.manage','users.manage','accounts.manage','reports.export','audit.view')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id,permission_key)
SELECT r.id,p.key FROM roles r CROSS JOIN permissions p
WHERE r.name='Payment Operator' AND p.key IN ('dashboard.view','transactions.view','transactions.initiate')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(role_id,permission_key)
SELECT r.id,p.key FROM roles r CROSS JOIN permissions p
WHERE r.name='Auditor' AND p.key IN ('dashboard.view','transactions.view','reports.export','audit.view')
ON CONFLICT DO NOTHING;

INSERT INTO app_settings(key,value) VALUES
 ('branding', jsonb_build_object('appName','Payment Notification Gateway','subtitle','Payment Notification & Transaction Gateway','companyName','Mesina Farms','primaryColor','#1677C8','secondaryColor','#15243A','accentColor','#16A36A','theme','system')),
 ('general', jsonb_build_object('timezone','Asia/Manila','locale','en-PH','currency','PHP')),
 ('verification', jsonb_build_object('secondObservationDelaySeconds',60,'requireIndependentObservation',true))
ON CONFLICT(key) DO NOTHING;

-- Personal payment account directory. Metadata only: never store PINs, OTPs,
-- passwords, CVVs, or online-banking credentials in this table.
CREATE TABLE IF NOT EXISTS payment_accounts (
 id BIGSERIAL PRIMARY KEY,
 provider TEXT NOT NULL CHECK(provider IN ('GCash','Maya','Bank')),
 institution_name TEXT NOT NULL DEFAULT '',
 account_label TEXT NOT NULL,
 account_holder TEXT NOT NULL DEFAULT '',
 account_identifier TEXT NOT NULL,
 account_type TEXT NOT NULL DEFAULT '',
 notes TEXT NOT NULL DEFAULT '',
 is_active BOOLEAN NOT NULL DEFAULT TRUE,
 integration_status TEXT NOT NULL DEFAULT 'Not connected' CHECK(integration_status IN ('Not connected','Configured only','Connected - unverified','Verified integration')),
 created_by BIGINT REFERENCES users(id),
 updated_by BIGINT REFERENCES users(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payment_accounts_provider ON payment_accounts(provider,is_active);
