-- Migration 007: the user's thumbs up or down on a chat answer.
-- NULL = no vote. Existing messages start as NULL.

ALTER TABLE agent_messages ADD COLUMN feedback TEXT CHECK (feedback IS NULL OR feedback IN ('up', 'down'));
