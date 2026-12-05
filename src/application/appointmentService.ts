import { randomUUID } from "node:crypto";
import {
  APPOINTMENT_DURATION_MINUTES,
  Appointment,
  AppointmentAlreadyCancelledError,
  AppointmentRepository,
  CreateAppointmentInput,
  Customer,
  CustomerNotFoundError,
  ListAppointmentsFilter,
  SlotUnavailableError,
  UpdateAppointmentInput,
  Vehicle,
} from "../domain/appointment";

export class AppointmentService {
  constructor(private readonly repository: AppointmentRepository) {}

  list(filter?: ListAppointmentsFilter) {
    return this.repository.list(filter);
  }
  findById(id: string) {
    return this.repository.findById(id);
  }
  create(input: CreateAppointmentInput) {
    return this.repository.create(input);
  }
  update(id: string, input: UpdateAppointmentInput) {
    return this.repository.update(id, input);
  }
  cancel(id: string) {
    return this.repository.cancel(id);
  }
}

const DURATION_MS = APPOINTMENT_DURATION_MINUTES * 60_000;
const startOf = (date: string, time: string) =>
  Date.parse(`${date}T${time}:00Z`);

export class InMemoryAppointmentRepository implements AppointmentRepository {
  private readonly appointments = new Map<string, Appointment>();
  private readonly customers = new Map<string, Customer>();
  private readonly vehiclesByVin = new Map<string, Vehicle>();

  /** Mirrors the database rule: ENABLED appointments cannot overlap. */
  private assertSlotFree(date: string, time: string, ignoreId?: string) {
    const start = startOf(date, time);
    for (const other of this.appointments.values()) {
      if (other.id === ignoreId || other.status !== "ENABLED") continue;
      const otherStart = startOf(other.date, other.time);
      if (
        start < otherStart + DURATION_MS &&
        otherStart < start + DURATION_MS
      ) {
        throw new SlotUnavailableError();
      }
    }
  }

  async list(filter?: ListAppointmentsFilter) {
    const all = [...this.appointments.values()];
    return filter?.date ? all.filter((a) => a.date === filter.date) : all;
  }

  async findById(id: string) {
    return this.appointments.get(id) ?? null;
  }

  async create(input: CreateAppointmentInput) {
    // Validate everything before storing anything, so a failure persists nothing.
    const existing =
      input.customerId !== undefined
        ? this.customers.get(input.customerId)
        : undefined;
    if (input.customerId !== undefined && !existing) {
      throw new CustomerNotFoundError();
    }
    this.assertSlotFree(input.date, input.time);

    const customer: Customer = existing ?? {
      id: randomUUID(),
      ...(input.customer as Omit<Customer, "id">),
    };
    this.customers.set(customer.id, customer);

    const vehicle: Vehicle = {
      id: this.vehiclesByVin.get(input.vehicle.vin)?.id ?? randomUUID(),
      ...input.vehicle,
    };
    this.vehiclesByVin.set(vehicle.vin, vehicle);

    const now = new Date().toISOString();
    const appointment: Appointment = {
      id: randomUUID(),
      customer,
      vehicle,
      date: input.date,
      time: input.time,
      comments: input.comments,
      status: "ENABLED",
      createdAt: now,
      updatedAt: now,
    };
    this.appointments.set(appointment.id, appointment);
    return appointment;
  }

  async update(id: string, input: UpdateAppointmentInput) {
    const current = this.appointments.get(id);
    if (!current) return null;
    const defined = Object.fromEntries(
      Object.entries(input).filter(([, v]) => v !== undefined),
    );
    const appointment: Appointment = {
      ...current,
      ...defined,
      updatedAt: new Date().toISOString(),
    };
    if (appointment.status === "ENABLED") {
      this.assertSlotFree(appointment.date, appointment.time, id);
    }
    this.appointments.set(id, appointment);
    return appointment;
  }

  async cancel(id: string) {
    const current = this.appointments.get(id);
    if (!current) return null;
    if (current.status === "DISABLED") {
      throw new AppointmentAlreadyCancelledError();
    }
    const cancelled: Appointment = {
      ...current,
      status: "DISABLED",
      updatedAt: new Date().toISOString(),
    };
    this.appointments.set(id, cancelled);
    return cancelled;
  }
}
