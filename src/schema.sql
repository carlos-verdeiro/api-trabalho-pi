-- Executado automaticamente na inicialização da API (db.init).
-- Todos os comandos são idempotentes.

CREATE TABLE IF NOT EXISTS esps (
  id            SERIAL PRIMARY KEY,
  mac           VARCHAR(64)  NOT NULL UNIQUE,
  nome          VARCHAR(100),
  latitude      DOUBLE PRECISION NOT NULL CHECK (latitude  BETWEEN -90  AND 90),
  longitude     DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  token_esp     VARCHAR(128) NOT NULL UNIQUE,
  codigo_auth   VARCHAR(4) NOT NULL UNIQUE,
  inserido      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  ultimo_envio  TIMESTAMPTZ
);
ALTER TABLE esps ADD COLUMN IF NOT EXISTS codigo_auth VARCHAR(4);

UPDATE esps
   SET codigo_auth = UPPER(SUBSTRING(MD5(RANDOM()::text || id::text) FROM 1 FOR 4))
 WHERE codigo_auth IS NULL;

ALTER TABLE esps ALTER COLUMN codigo_auth SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_esps_codigo_auth ON esps (codigo_auth);

CREATE TABLE IF NOT EXISTS apps (
  id        SERIAL PRIMARY KEY,
  app_token VARCHAR(128) NOT NULL UNIQUE,
  inserido  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vinculos (
  app_id   INTEGER     NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
  esp_id   INTEGER     NOT NULL REFERENCES esps(id) ON DELETE CASCADE,
  inserido TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (app_id, esp_id)
);

CREATE TABLE IF NOT EXISTS leituras (
  id            SERIAL PRIMARY KEY,
  esp_id        INTEGER     NOT NULL REFERENCES esps(id) ON DELETE CASCADE,
  tempo_leitura TIMESTAMPTZ NOT NULL,
  temperatura   DOUBLE PRECISION NOT NULL,
  humidade      DOUBLE PRECISION NOT NULL,
  pm25          DOUBLE PRECISION,
  pm10          DOUBLE PRECISION,
  mq135         DOUBLE PRECISION,
  latitude      DOUBLE PRECISION,
  longitude     DOUBLE PRECISION,
  inserido      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Bancos criados antes dos sensores de ar: adiciona as colunas novas.
-- (nulas nas leituras antigas; o MQ-135 também pode ficar NULL quando a leitura não estiver disponível)
ALTER TABLE leituras ADD COLUMN IF NOT EXISTS pm25  DOUBLE PRECISION;
ALTER TABLE leituras ADD COLUMN IF NOT EXISTS pm10  DOUBLE PRECISION;
ALTER TABLE leituras ADD COLUMN IF NOT EXISTS mq135 DOUBLE PRECISION;
-- Snapshot da localização do ESP no instante em que cada leitura foi coletada.
-- Leituras antigas permanecem NULL, pois não é possível inferir com segurança
-- onde o dispositivo estava quando foram registradas.
ALTER TABLE leituras ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE leituras ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

CREATE INDEX IF NOT EXISTS idx_leituras_esp_tempo ON leituras (esp_id, tempo_leitura DESC);
CREATE INDEX IF NOT EXISTS idx_leituras_tempo     ON leituras (tempo_leitura);
CREATE INDEX IF NOT EXISTS idx_vinculos_esp       ON vinculos (esp_id);
