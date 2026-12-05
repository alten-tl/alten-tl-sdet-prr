CREATE TABLE customer (
  id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name      VARCHAR(150) NOT NULL,
  timezone  VARCHAR(64)  NOT NULL,
  address   TEXT
);

CREATE TABLE vehicle (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vin            CHAR(17)    NOT NULL UNIQUE,
  license_plate  VARCHAR(15) NOT NULL UNIQUE,
  color          VARCHAR(30),
  year           SMALLINT CHECK (year BETWEEN 1900 AND 2100),
  model          VARCHAR(80)
);

CREATE TABLE appointment (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  UUID NOT NULL REFERENCES customer(id),
  vehicle_id   UUID NOT NULL REFERENCES vehicle(id),
  date         DATE NOT NULL,
  time         TIME NOT NULL,
  comments     TEXT,
  status       VARCHAR(10) NOT NULL DEFAULT 'ENABLED'
               CHECK (status IN ('ENABLED', 'DISABLED')),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_appointment_customer ON appointment(customer_id);
CREATE INDEX idx_appointment_vehicle  ON appointment(vehicle_id);
CREATE INDEX idx_appointment_schedule ON appointment(date, time);