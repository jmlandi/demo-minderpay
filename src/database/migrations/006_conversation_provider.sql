-- Migration 006: each conversation keeps the LLM provider that answered its first question (Claude or OpenAI),
-- so the model stays the same from the conversation's start to its end, even after a restart.
-- NULL = not chosen yet (the first answer picks it). Existing conversations start as NULL.

ALTER TABLE agent_conversations ADD COLUMN provider TEXT CHECK (provider IS NULL OR provider IN ('anthropic', 'openai'));
