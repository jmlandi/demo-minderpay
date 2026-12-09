-- Migration 001: customers and accounts.
-- Money always in integer cents (INTEGER), never REAL/float.

CREATE TABLE customers (
  id          TEXT PRIMARY KEY,
  type        TEXT NOT NULL CHECK (type IN ('PF', 'PJ')),
  name        TEXT NOT NULL,
  document    TEXT NOT NULL UNIQUE,          -- digits only; unique in the system
  email       TEXT NOT NULL,
  phone       TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE TABLE accounts (
  id             TEXT PRIMARY KEY,
  customer_id    TEXT NOT NULL REFERENCES customers(id),
  branch         TEXT NOT NULL,
  number         TEXT NOT NULL UNIQUE,
  status         TEXT NOT NULL CHECK (status IN ('ACTIVE', 'BLOCKED', 'CLOSED')),
  balance_cents  INTEGER NOT NULL CHECK (balance_cents >= 0),  -- 2nd barrier: balance never negative
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE INDEX idx_accounts_customer ON accounts (customer_id);
