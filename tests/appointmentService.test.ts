import { describe, expect, it } from 'vitest';
import { AppointmentService, InMemoryAppointmentRepository } from '../src/application/appointmentService';
import { createAppointmentSchema, updateAppointmentSchema } from '../src/application/appointmentSchemas';

const valid = {
  customer: { name: ' Ana Pérez ', timezone: 'America/Bogota' },
  vehicle: { vin: '1hgcm82633a004352', licensePlate: 'abc123' },
  date: '2026-12-15',
  time: '09:30',
};

describe('AppointmentService', () => {
  it('creates, reads, updates and deletes an appointment', async () => {
    const service = new AppointmentService(new InMemoryAppointmentRepository());
    const created = await service.create(createAppointmentSchema.parse(valid));
    expect(created.status).toBe('ENABLED');
    expect(created.customer.name).toBe('Ana Pérez');
    expect(await service.findById(created.id)).toEqual(created);
    expect((await service.update(created.id, { status: 'DISABLED' }))?.status).toBe('DISABLED');
    expect(await service.delete(created.id)).toBe(true);
    expect(await service.findById(created.id)).toBeNull();
  });
});

describe('appointment schemas', () => {
  it('normalizes VIN and license plate', () => {
    const parsed = createAppointmentSchema.parse(valid);
    expect(parsed.vehicle.vin).toBe('1HGCM82633A004352');
    expect(parsed.vehicle.licensePlate).toBe('ABC123');
  });

  it.each([
    ['bad date', { ...valid, date: '2026-02-30' }],
    ['bad time', { ...valid, time: '25:00' }],
    ['bad timezone', { ...valid, customer: { ...valid.customer, timezone: 'Mars/Base' } }],
    ['short VIN', { ...valid, vehicle: { ...valid.vehicle, vin: 'ABC' } }],
  ])('rejects %s', (_name, input) => {
    expect(createAppointmentSchema.safeParse(input).success).toBe(false);
  });

  it('rejects unknown status on update', () => {
    expect(updateAppointmentSchema.safeParse({ status: 'CANCELLED' }).success).toBe(false);
  });
});
