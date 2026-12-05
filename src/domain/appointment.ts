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

export interface CreateAppointmentInput {
  customer: Omit<Customer, "id">;
  vehicle: Omit<Vehicle, "id">;
  date: string;
  time: string;
  comments?: string;
}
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
  delete(id: string): Promise<boolean>;
}
