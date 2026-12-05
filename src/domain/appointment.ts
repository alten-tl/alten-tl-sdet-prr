export type AppointmentStatus = "ENABLED" | "DISABLED";

export interface Customer {
  id: string;
  name: string;
  timezone: string;
  address?: string;
}
export interface Vehicle {
  id: string;
  vin: string;
  licensePlate: string;
  color?: string;
  year?: number;
  model?: string;
}

export interface Appointment {
  id: string;
  customer: Customer;
  vehicle: Vehicle;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  comments?: string;
  status: AppointmentStatus;
  createdAt: string;
  updatedAt: string;
}

/** Every appointment occupies [time, time + duration). Keep in sync with database/init.sql. */
export const APPOINTMENT_DURATION_MINUTES = 30;

export class CustomerNotFoundError extends Error {
  constructor() {
    super("Customer not found");
    this.name = "CustomerNotFoundError";
  }
}

export class SlotUnavailableError extends Error {
  constructor() {
    super("Time slot already booked");
    this.name = "SlotUnavailableError";
  }
}

export class AppointmentAlreadyCancelledError extends Error {
  constructor() {
    super("Appointment already cancelled");
    this.name = "AppointmentAlreadyCancelledError";
  }
}

interface CreateAppointmentBase {
  vehicle: Omit<Vehicle, "id">;
  date: string;
  time: string;
  comments?: string;
}

/** Book for an existing customer (`customerId`) or create a new one (`customer`). */
export type CreateAppointmentInput = CreateAppointmentBase &
  (
    | { customerId: string; customer?: undefined }
    | { customer: Omit<Customer, "id">; customerId?: undefined }
  );
export interface UpdateAppointmentInput {
  date?: string;
  time?: string;
  comments?: string;
  status?: AppointmentStatus;
}

export interface ListAppointmentsFilter {
  date?: string;
}
export interface AppointmentRepository {
  list(filter?: ListAppointmentsFilter): Promise<Appointment[]>;
  findById(id: string): Promise<Appointment | null>;
  create(input: CreateAppointmentInput): Promise<Appointment>;
  update(
    id: string,
    input: UpdateAppointmentInput,
  ): Promise<Appointment | null>;
  /**
   * Logical cancellation: sets status to DISABLED and refreshes updatedAt.
   * Returns null when the appointment does not exist and throws
   * AppointmentAlreadyCancelledError when it is already DISABLED.
   */
  cancel(id: string): Promise<Appointment | null>;
}
