import { z } from 'zod';

const isTimezone = (tz: string) => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };
const isRealDate = (d: string) => { const p = new Date(`${d}T00:00:00Z`); return !Number.isNaN(p.getTime()) && p.toISOString().startsWith(d); };

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDate, 'Invalid date');
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:MM');

export const customerSchema = z.object({
  name: z.string().trim().min(1).max(150),
  timezone: z.string().trim().min(1).max(64).refine(isTimezone, 'Invalid IANA timezone'),
  address: z.string().trim().max(500).optional(),
}).strict();

export const vehicleSchema = z.object({
  vin: z.string().trim().toUpperCase().regex(/^[A-HJ-NPR-Z0-9]{17}$/, 'VIN must have 17 characters'),
  licensePlate: z.string().trim().toUpperCase().min(1).max(15),
  color: z.string().trim().max(30).optional(),
  year: z.number().int().min(1900).max(2100).optional(),
  model: z.string().trim().max(80).optional(),
}).strict();

export const createAppointmentSchema = z.object({
  customer: customerSchema,
  vehicle: vehicleSchema,
  date: dateSchema,
  time: timeSchema,
  comments: z.string().trim().max(1000).optional(),
}).strict();

export const updateAppointmentSchema = z.object({
  date: dateSchema.optional(),
  time: timeSchema.optional(),
  comments: z.string().trim().max(1000).optional(),
  status: z.enum(['ENABLED', 'DISABLED']).optional(),
}).strict();

export const appointmentIdSchema = z.string().uuid();
