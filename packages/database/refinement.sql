-- Additive update for installations with the original competition schema.
BEGIN;
ALTER TABLE carts ADD COLUMN IF NOT EXISTS session_diet text;
ALTER TABLE carts ADD COLUMN IF NOT EXISTS session_allergens jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE confirmations ADD COLUMN IF NOT EXISTS group_id text;
COMMIT;
