-- Migration 004: conversations with the statement agent.
-- Each account has a "current" conversation (the most recent); "New conversation" creates another and the old one is kept.

CREATE TABLE agent_conversations (
  id          TEXT PRIMARY KEY,
  account_id  TEXT NOT NULL REFERENCES accounts(id),
  created_at  TEXT NOT NULL
);

CREATE INDEX idx_agent_conversations_account ON agent_conversations (account_id, created_at);

CREATE TABLE agent_messages (
  id               TEXT PRIMARY KEY,
  conversation_id  TEXT NOT NULL REFERENCES agent_conversations(id),
  role             TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content          TEXT NOT NULL,
  source           TEXT CHECK (source IS NULL OR source IN ('llm', 'mock')),  -- who wrote the answer
  created_at       TEXT NOT NULL
);

CREATE INDEX idx_agent_messages_conversation ON agent_messages (conversation_id, created_at);
