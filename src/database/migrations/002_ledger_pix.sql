-- Migration 002: ledger (transactions) and Pix keys.

-- The ledger is like a bank statement: only new lines are written, nothing is ever changed or deleted.
CREATE TABLE transactions (
  id                      TEXT PRIMARY KEY,
  account_id              TEXT NOT NULL REFERENCES accounts(id),
  type                    TEXT NOT NULL CHECK (type IN
                            ('PIX_IN', 'PIX_OUT', 'CARD_PURCHASE', 'CHARGE_SETTLEMENT', 'FEE', 'REVERSAL', 'DEPOSIT')),
  direction               TEXT NOT NULL CHECK (direction IN ('CREDIT', 'DEBIT')),
  amount_cents            INTEGER NOT NULL CHECK (amount_cents > 0),
  balance_after_cents     INTEGER NOT NULL CHECK (balance_after_cents >= 0),
  status                  TEXT NOT NULL CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'REVERSED')),
  category                TEXT NOT NULL,
  description             TEXT NOT NULL,
  counterparty_name       TEXT,
  idempotency_key         TEXT UNIQUE,              -- same key = same operation, never duplicates
  related_transaction_id  TEXT REFERENCES transactions(id),
  created_at              TEXT NOT NULL,
  updated_at              TEXT NOT NULL
);

CREATE INDEX idx_transactions_account_date ON transactions (account_id, created_at);
CREATE INDEX idx_transactions_related ON transactions (related_transaction_id);

-- Each transaction can be reversed at most once.
CREATE UNIQUE INDEX idx_transactions_single_reversal
  ON transactions (related_transaction_id) WHERE type = 'REVERSAL';

-- Immutability enforced by the database itself: any UPDATE/DELETE is refused.
CREATE TRIGGER transactions_no_update BEFORE UPDATE ON transactions
BEGIN SELECT RAISE(ABORT, 'O ledger é imutável: use um estorno (REVERSAL).'); END;

CREATE TRIGGER transactions_no_delete BEFORE DELETE ON transactions
BEGIN SELECT RAISE(ABORT, 'O ledger é imutável: use um estorno (REVERSAL).'); END;

CREATE TABLE pix_keys (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts(id),
  key_type    TEXT NOT NULL CHECK (key_type IN ('CPF', 'CNPJ', 'EMAIL', 'PHONE', 'RANDOM')),
  key_value   TEXT NOT NULL UNIQUE,                 -- a key points to a single account in the system
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX idx_pix_keys_account ON pix_keys (account_id);
