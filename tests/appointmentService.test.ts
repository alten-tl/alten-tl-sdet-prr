import { describe, expect, it } from "vitest";
import {
  AppointmentService,
  InMemoryAppointmentRepository,
} from "../src/application/appointmentService";
import {
  createAppointmentSchema,
  listAppointmentsQuerySchema,
  updateAppointmentSchema,
} from "../src/application/appointmentSchemas";

const valid = {
  customer: { name: " Ana Pérez ", timezone: "America/Bogota" },
  vehicle: { vin: "1hgcm82633a004352", licensePlate: "abc123" },
  date: "2026-12-15",
  time: "09:30",
};

describe("AppointmentService", () => {
  it("creates, reads, updates and deletes an appointment", async () => {
    const service = new AppointmentService(new InMemoryAppointmentRepository());
    const created = await service.create(createAppointmentSchema.parse(valid));
    expect(created.status).toBe("ENABLED");
    expect(created.customer.name).toBe("Ana Pérez");
    expect(await service.findById(created.id)).toEqual(created);
    expect(
      (await service.update(created.id, { status: "DISABLED" }))?.status,
    ).toBe("DISABLED");
    expect(await service.delete(created.id)).toBe(true);
    expect(await service.findById(created.id)).toBeNull();
  });
});

describe("appointment schemas", () => {
  it("normalizes VIN and license plate", () => {
    const parsed = createAppointmentSchema.parse(valid);
    expect(parsed.vehicle.vin).toBe("1HGCM82633A004352");
    expect(parsed.vehicle.licensePlate).toBe("ABC123");
  });

  it.each([
    ["bad date", { ...valid, date: "2026-02-30" }],
    ["bad time", { ...valid, time: "25:00" }],
    [
      "bad timezone",
      { ...valid, customer: { ...valid.customer, timezone: "Mars/Base" } },
    ],
    ["short VIN", { ...valid, vehicle: { ...valid.vehicle, vin: "ABC" } }],
  ])("rejects %s", (_name, input) => {
    expect(createAppointmentSchema.safeParse(input).success).toBe(false);
  });

  it("rejects unknown status on update", () => {
    expect(
      updateAppointmentSchema.safeParse({ status: "CANCELLED" }).success,
    ).toBe(false);
  });
});

describe("list appointments by date", () => {
  const create = (service: AppointmentService, date: string, n: number) =>
    service.create(
      createAppointmentSchema.parse({
        ...valid,
        vehicle: {
          vin: `1HGCM8263${String(n).padStart(8, "0")}`,
          licensePlate: `P${n}`,
        },
        date,
      }),
    );

  it("returns only the appointments of the requested date", async () => {
    const service = new AppointmentService(new InMemoryAppointmentRepository());
    const a = await create(service, "2026-12-05", 1);
    const b = await create(service, "2026-12-05", 2);
    await create(service, "2026-12-15", 3);

    const result = await service.list({ date: "2026-12-05" });
    expect(result.map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
  });

  it("returns an empty list when there are no appointments on that date", async () => {
    const service = new AppointmentService(new InMemoryAppointmentRepository());
    await create(service, "2026-12-15", 1);
    expect(await service.list({ date: "2026-12-05" })).toEqual([]);
  });

  it("returns everything when no filter is given", async () => {
    const service = new AppointmentService(new InMemoryAppointmentRepository());
    await create(service, "2026-12-05", 1);
    await create(service, "2026-12-15", 2);
    expect(await service.list()).toHaveLength(2);
    expect(await service.list({})).toHaveLength(2);
  });
});

describe("listAppointmentsQuerySchema", () => {
  it("accepts no params or a valid date", () => {
    expect(listAppointmentsQuerySchema.safeParse({}).success).toBe(true);
    expect(
      listAppointmentsQuerySchema.safeParse({ date: "2026-12-05" }).success,
    ).toBe(true);
  });

  it.each([
    ["bad format", { date: "05-12-2026" }],
    ["impossible date", { date: "2026-02-30" }],
    ["unknown param", { fecha: "2026-12-05" }],
  ])("rejects %s", (_n, q) => {
    expect(listAppointmentsQuerySchema.safeParse(q).success).toBe(false);
  });
});
