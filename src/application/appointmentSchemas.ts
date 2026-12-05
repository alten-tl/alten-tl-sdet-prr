import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

const isTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
const isRealDate = (d: string) => {
  const p = new Date(`${d}T00:00:00Z`);
  return !Number.isNaN(p.getTime()) && p.toISOString().startsWith(d);
};

const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(isRealDate, "Invalid date")
  .openapi({
    description: "Calendar date (YYYY-MM-DD)",
    example: "2026-12-15",
  });
const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM")
  .openapi({ description: "24h time (HH:MM)", example: "09:30" });

export const listAppointmentsQuerySchema = z
  .object({
    date: dateSchema.optional(),
  })
  .strict();

export const customerSchema = z
  .object({
    name: z.string().trim().min(1).max(150).openapi({ example: "Ana Pérez" }),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(isTimezone, "Invalid IANA timezone")
      .openapi({ description: "IANA timezone", example: "America/Bogota" }),
    address: z.string().trim().max(500).optional(),
  })
  .strict();

export const vehicleSchema = z
  .object({
    vin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-HJ-NPR-Z0-9]{17}$/, "VIN must have 17 characters")
      .openapi({
        description: "17 characters, no I, O or Q. Stored in uppercase",
        example: "1HGCM82633A004352",
      }),
    licensePlate: z
      .string()
      .trim()
      .toUpperCase()
      .min(1)
      .max(15)
      .openapi({ example: "ABC123" }),
    color: z.string().trim().max(30).optional(),
    year: z.number().int().min(1900).max(2100).optional(),
    model: z.string().trim().max(80).optional(),
  })
  .strict();

const bookingFields = {
  vehicle: vehicleSchema,
  date: dateSchema,
  time: timeSchema,
  comments: z.string().trim().max(1000).optional(),
};

/** Book for an existing customer. */
const createForExistingCustomerSchema = z
  .object({
    customerId: z.string().uuid().openapi({
      description:
        "Id of an existing customer (see `customer.id` in any appointment)",
    }),
    ...bookingFields,
  })
  .strict();

/** Book for a new customer, created together with the appointment. */
const createForNewCustomerSchema = z
  .object({ customer: customerSchema, ...bookingFields })
  .strict();

/** Exactly one of `customerId` or `customer`. */
export const createAppointmentSchema = z.union([
  createForExistingCustomerSchema,
  createForNewCustomerSchema,
]);

export const updateAppointmentSchema = z
  .object({
    date: dateSchema.optional(),
    time: timeSchema.optional(),
    comments: z.string().trim().max(1000).optional(),
    status: z
      .enum(["ENABLED", "DISABLED"])
      .optional()
      .openapi({ description: "Appointment status" }),
  })
  .strict();

export const appointmentIdSchema = z.string().uuid();
