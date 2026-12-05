import { randomUUID } from "node:crypto";
import {
  Appointment,
  AppointmentRepository,
  CreateAppointmentInput,
  ListAppointmentsFilter,
  UpdateAppointmentInput,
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
  delete(id: string) {
    return this.repository.delete(id);
  }
}

export class InMemoryAppointmentRepository implements AppointmentRepository {
  private readonly appointments = new Map<string, Appointment>();

  async list(filter?: ListAppointmentsFilter) {
    const all = [...this.appointments.values()];
    return filter?.date ? all.filter((a) => a.date === filter.date) : all;
  }

  async findById(id: string) {
    return this.appointments.get(id) ?? null;
  }

  async create(input: CreateAppointmentInput) {
    const now = new Date().toISOString();
    const appointment: Appointment = {
      id: randomUUID(),
      customer: { id: randomUUID(), ...input.customer },
      vehicle: { id: randomUUID(), ...input.vehicle },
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
    const appointment = {
      ...current,
      ...defined,
      updatedAt: new Date().toISOString(),
    };
    this.appointments.set(id, appointment);
    return appointment;
  }

  async delete(id: string) {
    return this.appointments.delete(id);
  }
}
