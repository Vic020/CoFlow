-- A linked web service never stores a second copy of a model key. Keep the
-- reference after deletion so the owner can select a replacement and verify it.
ALTER TABLE assistant_web_configs
  ALTER COLUMN secret DROP NOT NULL,
  ADD COLUMN model_config_id text,
  ADD COLUMN model_verified_at timestamptz,
  ADD CONSTRAINT assistant_web_key_source CHECK (
    (secret IS NOT NULL AND model_config_id IS NULL AND model_verified_at IS NULL)
    OR (secret IS NULL AND provider = 'deepseek' AND model_config_id IS NOT NULL AND model_verified_at IS NOT NULL)
  );
