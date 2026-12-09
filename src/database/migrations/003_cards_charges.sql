-- Migration 003: cards, card purchases and charges (merchant).

-- For security, the full number and the CVV are NEVER stored: only the last 4 digits.
CREATE TABLE cards (
  id            TEXT PRIMARY KEY,
  account_id    TEXT NOT NULL REFERENCES accounts(id),
  kind          TEXT NOT NULL CHECK (kind IN ('DEBIT', 'CREDIT')),
  is_virtual    INTEGER NOT NULL CHECK (is_virtual IN (0, 1)),
  brand         TEXT NOT NULL CHECK (brand IN ('MASTERCARD', 'VISA', 'ELO')),
  last4         TEXT NOT NULL CHECK (length(last4) = 4),
  holder_name   TEXT NOT NULL,
  limit_cents   INTEGER CHECK (limit_cents IS NULL OR limit_cents >= 0),  -- credit only
  used_cents    INTEGER NOT NULL DEFAULT 0 CHECK (used_cents >= 0),       -- limit already used
  status        TEXT NOT NULL CHECK (status IN ('ACTIVE', 'BLOCKED', 'CANCELED')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE INDEX idx_cards_account ON cards (account_id);

-- Record of each purchase. With debit it points to the ledger transaction; with credit it only uses the limit.
CREATE TABLE card_purchases (
  id               TEXT PRIMARY KEY,
  card_id          TEXT NOT NULL REFERENCES cards(id),
  amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
  installments     INTEGER NOT NULL CHECK (installments BETWEEN 1 AND 12),
  merchant_name    TEXT NOT NULL,
  category         TEXT NOT NULL,
  transaction_id   TEXT REFERENCES transactions(id),
  idempotency_key  TEXT NOT NULL UNIQUE,
  created_at       TEXT NOT NULL
);

CREATE INDEX idx_card_purchases_card ON card_purchases (card_id);

CREATE TABLE charges (
  id                          TEXT PRIMARY KEY,
  account_id                  TEXT NOT NULL REFERENCES accounts(id),   -- merchant's account
  amount_cents                INTEGER NOT NULL CHECK (amount_cents > 0), -- gross amount
  method                      TEXT NOT NULL CHECK (method IN ('PIX', 'DEBIT', 'CREDIT', 'PAYMENT_LINK')),
  installments                INTEGER NOT NULL CHECK (installments BETWEEN 1 AND 12),
  fee_cents                   INTEGER NOT NULL CHECK (fee_cents >= 0),   -- fee (MDR)
  net_amount_cents            INTEGER NOT NULL CHECK (net_amount_cents >= 0),
  status                      TEXT NOT NULL CHECK (status IN ('PENDING', 'PAID', 'CANCELED', 'REFUNDED')),
  description                 TEXT NOT NULL,
  paid_at                     TEXT,
  settlement_transaction_id   TEXT REFERENCES transactions(id),
  fee_transaction_id          TEXT REFERENCES transactions(id),
  created_at                  TEXT NOT NULL,
  updated_at                  TEXT NOT NULL,
  CHECK (fee_cents + net_amount_cents = amount_cents)                    -- gross = fee + net, always
);

CREATE INDEX idx_charges_account ON charges (account_id, created_at);
