import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  Appointment,
  AppointmentAlreadyCancelledError,
  AppointmentRepository,
  AppointmentStatus,
  CreateAppointmentInput,
  CustomerNotFoundError,
  ListAppointmentsFilter,
  SlotUnavailableError,
  UpdateAppointmentInput,
} from "../../domain/appointment";

interface AppointmentRow {
  id: string;
  date: string;
  time: string;
  comments: string | null;
  status: AppointmentStatus;
  created_at: Date;
  updated_at: Date;

  customer_id: string;
  customer_name: string;
  customer_timezone: string;
  customer_address: string | null;

  vehicle_id: string;
  vehicle_vin: string;
  vehicle_license_plate: string;
  vehicle_color: string | null;
  vehicle_year: number | null;
  vehicle_model: string | null;
}

const SELECT = `
  SELECT a.id, to_char(a.date, 'YYYY-MM-DD') AS date, to_char(a.time, 'HH24:MI') AS time, a.comments, a.status, a.created_at, a.updated_at,
         c.id AS customer_id, c.name AS customer_name, c.timezone AS customer_timezone, c.address AS customer_address,
         v.id AS vehicle_id, v.vin AS vehicle_vin, v.license_plate AS vehicle_license_plate, v.color AS vehicle_color, 
         v.year AS vehicle_year, v.model AS vehicle_model
  FROM appointment a JOIN customer c ON c.id = a.customer_id JOIN vehicle v ON v.id = a.vehicle_id`;

const mapRow = (r: AppointmentRow): Appointment => ({
  id: r.id,
  customer: {
    id: r.customer_id,
    name: r.customer_name,
    timezone: r.customer_timezone,
    address: r.customer_address ?? undefined,
  },
  vehicle: {
    id: r.vehicle_id,
    vin: r.vehicle_vin,
    licensePlate: r.vehicle_license_plate,
    color: r.vehicle_color ?? undefined,
    year: r.vehicle_year ?? undefined,
    model: r.vehicle_model ?? undefined,
  },
  date: r.date,
  time: r.time,
  comments: r.comments ?? undefined,
  status: r.status,
  createdAt: r.created_at.toISOString(),
  updatedAt: r.updated_at.toISOString(),
});

/** PostgreSQL exclusion_violation raised by ex_appointment_no_overlap. */
const EXCLUSION_VIOLATION = "23P01";

const translateError = (error: unknown) =>
  (error as { code?: string })?.code === EXCLUSION_VIOLATION
    ? new SlotUnavailableError()
    : error;

export class PostgresAppointmentRepository implements AppointmentRepository {
  constructor(private readonly pool: Pool) {}

  async list(filter?: ListAppointmentsFilter) {
    const where = filter?.date ? ` WHERE a.date = $1` : "";
    const params = filter?.date ? [filter.date] : [];
    const { rows } = await this.pool.query<AppointmentRow>(
      `${SELECT} ${where} ORDER BY a.date DESC, a.time DESC`,
      params,
    );

    return rows.map(mapRow);
  }

  async findById(id: string) {
    const { rows } = await this.pool.query<AppointmentRow>(
      `${SELECT} WHERE a.id = $1`,
      [id],
    );
    return rows[0] ? mapRow(rows[0]) : null;
  }

  async create(input: CreateAppointmentInput) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const { vehicle } = input;

      let customerId: string;
      if (input.customerId !== undefined) {
        const found = await client.query(
          "SELECT 1 FROM customer WHERE id = $1",
          [input.customerId],
        );
        if (found.rowCount === 0) throw new CustomerNotFoundError();
        customerId = input.customerId;
      } else {
        const customer = input.customer as NonNullable<typeof input.customer>;
        customerId = randomUUID();
        await client.query(
          "INSERT INTO customer (id, name, timezone, address) VALUES ($1, $2, $3, $4)",
          [
            customerId,
            customer.name,
            customer.timezone,
            customer.address ?? null,
          ],
        );
      }

      const v = await client.query<{ id: string }>(
        `INSERT INTO vehicle (id, vin, license_plate, color, year, model) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (vin) DO UPDATE SET license_plate = EXCLUDED.license_plate, color = EXCLUDED.color, year = EXCLUDED.year, model = EXCLUDED.model
         RETURNING id`,
        [
          randomUUID(),
          vehicle.vin,
          vehicle.licensePlate,
          vehicle.color ?? null,
          vehicle.year ?? null,
          vehicle.model ?? null,
        ],
      );

      const id = randomUUID();
      await client.query(
        "INSERT INTO appointment (id, customer_id, vehicle_id, date, time, comments) VALUES ($1, $2, $3, $4, $5, $6)",
        [
          id,
          customerId,
          v.rows[0].id,
          input.date,
          input.time,
          input.comments ?? null,
        ],
      );
      await client.query("COMMIT");
      return (await this.findById(id)) as Appointment;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw translateError(error);
    } finally {
      client.release();
    }
  }

  async update(id: string, input: UpdateAppointmentInput) {
    try {
      const result = await this.pool.query(
        "UPDATE appointment SET date = COALESCE($2, date), time = COALESCE($3, time), comments = COALESCE($4, comments), status = COALESCE($5, status), updated_at = now() WHERE id = $1",
        [id, input.date, input.time, input.comments, input.status],
      );
      return result.rowCount === 1 ? this.findById(id) : null;
    } catch (error) {
      throw translateError(error);
    }
  }

  async cancel(id: string) {
    // One conditional UPDATE keeps it atomic: of two simultaneous cancels only one matches.
    const result = await this.pool.query(
      "UPDATE appointment SET status = 'DISABLED', updated_at = now() WHERE id = $1 AND status = 'ENABLED'",
      [id],
    );
    const appointment = await this.findById(id);
    if (!appointment) return null;
    if (result.rowCount === 0) throw new AppointmentAlreadyCancelledError();
    return appointment;
  }
}
