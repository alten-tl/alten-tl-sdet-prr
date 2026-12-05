import { describe, expect, it } from "vitest";
import {
  AppointmentAlreadyCancelledError,
  CustomerNotFoundError,
  SlotUnavailableError,
} from "../src/domain/appointment";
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
  it("creates, reads, updates and cancels an appointment", async () => {
    const service = new AppointmentService(new InMemoryAppointmentRepository());
    const created = await service.create(createAppointmentSchema.parse(valid));
    expect(created.status).toBe("ENABLED");
    expect(created.customer.name).toBe("Ana Pérez");
    expect(await service.findById(created.id)).toEqual(created);
    expect(
      (await service.update(created.id, { comments: "updated" }))?.comments,
    ).toBe("updated");
    expect((await service.cancel(created.id))?.status).toBe("DISABLED");
    expect((await service.findById(created.id))?.status).toBe("DISABLED");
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
        time: `${String(8 + n).padStart(2, "0")}:00`,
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

describe("booking for a customer and overlap rules", () => {
  const setup = () => {
    const service = new AppointmentService(new InMemoryAppointmentRepository());
    const book = (time: string, n: number, date = "2026-12-10") =>
      service.create(
        createAppointmentSchema.parse({
          customer: { name: `Customer ${n}`, timezone: "America/Bogota" },
          vehicle: {
            vin: `1HGCM8263${String(n).padStart(8, "0")}`,
            licensePlate: `P${n}`,
          },
          date,
          time,
        }),
      );
    return { service, book };
  };

  it("books for an existing customer without creating a new one", async () => {
    const { service, book } = setup();
    const first = await book("14:30", 1);
    const second = await service.create(
      createAppointmentSchema.parse({
        customerId: first.customer.id,
        vehicle: { vin: "1HGCM82630000000X", licensePlate: "P2" },
        date: "2026-12-10",
        time: "15:00",
      }),
    );
    expect(second.customer).toEqual(first.customer);
  });

  it("rejects an unknown customerId and stores nothing", async () => {
    const { service } = setup();
    await expect(
      service.create(
        createAppointmentSchema.parse({
          customerId: "6f1b1f0e-0000-4000-8000-000000000000",
          vehicle: { vin: "1HGCM82630000000X", licensePlate: "P2" },
          date: "2026-12-10",
          time: "15:00",
        }),
      ),
    ).rejects.toBeInstanceOf(CustomerNotFoundError);
    expect(await service.list()).toEqual([]);
  });

  it.each([
    ["same time", "14:30"],
    ["starts inside", "14:45"],
    ["ends inside", "14:15"],
    ["one minute before the end", "14:59"],
    ["one minute before the start", "14:01"],
  ])("rejects an overlapping booking: %s", async (_name, time) => {
    const { service, book } = setup();
    await book("14:30", 1);
    await expect(book(time, 2)).rejects.toBeInstanceOf(SlotUnavailableError);
    expect(await service.list()).toHaveLength(1);
  });

  it.each([
    ["right after (15:00)", "15:00", "2026-12-10"],
    ["right before (14:00)", "14:00", "2026-12-10"],
    ["another day", "14:30", "2026-12-11"],
  ])(
    "accepts a back-to-back or separate booking: %s",
    async (_n, time, date) => {
      const { service, book } = setup();
      await book("14:30", 1);
      await expect(book(time, 2, date)).resolves.toBeDefined();
      expect(await service.list()).toHaveLength(2);
    },
  );

  it("rejects an overlap across midnight", async () => {
    const { book } = setup();
    await book("23:45", 1, "2026-12-10");
    await expect(book("00:00", 2, "2026-12-11")).rejects.toBeInstanceOf(
      SlotUnavailableError,
    );
  });

  it("lets a DISABLED appointment free its time", async () => {
    const { service, book } = setup();
    const first = await book("14:30", 1);
    await service.update(first.id, { status: "DISABLED" });
    await expect(book("14:30", 2)).resolves.toBeDefined();
  });

  it("rejects moving an appointment onto an occupied interval", async () => {
    const { service, book } = setup();
    await book("14:30", 1);
    const other = await book("16:00", 2);
    await expect(
      service.update(other.id, { time: "14:45" }),
    ).rejects.toBeInstanceOf(SlotUnavailableError);
    expect((await service.findById(other.id))?.time).toBe("16:00");
  });

  it("rejects re-enabling an appointment onto an occupied interval", async () => {
    const { service, book } = setup();
    const first = await book("14:30", 1);
    await service.update(first.id, { status: "DISABLED" });
    await book("14:30", 2);
    await expect(
      service.update(first.id, { status: "ENABLED" }),
    ).rejects.toBeInstanceOf(SlotUnavailableError);
  });

  it("allows updating comments, or keeping the same time, without conflicting with itself", async () => {
    const { service, book } = setup();
    const first = await book("14:30", 1);
    await expect(
      service.update(first.id, { comments: "hello" }),
    ).resolves.toMatchObject({ comments: "hello" });
    await expect(
      service.update(first.id, { date: "2026-12-10", time: "14:30" }),
    ).resolves.toBeDefined();
  });
});

describe("createAppointmentSchema customer reference", () => {
  const base = {
    vehicle: { vin: "1HGCM82633A004352", licensePlate: "ABC123" },
    date: "2026-12-10",
    time: "14:30",
  };
  const customer = { name: "Ana", timezone: "America/Bogota" };
  const customerId = "6f1b1f0e-0000-4000-8000-000000000000";

  it("accepts customerId alone or customer alone", () => {
    expect(
      createAppointmentSchema.safeParse({ ...base, customerId }).success,
    ).toBe(true);
    expect(
      createAppointmentSchema.safeParse({ ...base, customer }).success,
    ).toBe(true);
  });

  it("rejects both, neither, or a non-UUID customerId", () => {
    expect(
      createAppointmentSchema.safeParse({ ...base, customerId, customer })
        .success,
    ).toBe(false);
    expect(createAppointmentSchema.safeParse(base).success).toBe(false);
    expect(
      createAppointmentSchema.safeParse({ ...base, customerId: "123" }).success,
    ).toBe(false);
  });
});

describe("cancelling an appointment", () => {
  const setup = async (time = "14:30", date = "2026-12-10") => {
    const service = new AppointmentService(new InMemoryAppointmentRepository());
    const appointment = await service.create(
      createAppointmentSchema.parse({ ...valid, date, time }),
    );
    return { service, appointment };
  };

  it("sets DISABLED, refreshes updatedAt and keeps every other field", async () => {
    const { service, appointment } = await setup();
    await new Promise((r) => setTimeout(r, 5));

    const cancelled = await service.cancel(appointment.id);

    expect(cancelled?.status).toBe("DISABLED");
    expect(Date.parse(cancelled!.updatedAt)).toBeGreaterThan(
      Date.parse(appointment.updatedAt),
    );
    expect(cancelled).toEqual({
      ...appointment,
      status: "DISABLED",
      updatedAt: cancelled!.updatedAt,
    });
    expect(cancelled!.createdAt).toBe(appointment.createdAt);
  });

  it("rejects cancelling twice and does not touch updatedAt", async () => {
    const { service, appointment } = await setup();
    const first = await service.cancel(appointment.id);

    await expect(service.cancel(appointment.id)).rejects.toBeInstanceOf(
      AppointmentAlreadyCancelledError,
    );
    expect((await service.findById(appointment.id))?.updatedAt).toBe(
      first!.updatedAt,
    );
  });

  it("returns null for an unknown appointment", async () => {
    const { service } = await setup();
    expect(
      await service.cancel("6f1b1f0e-0000-4000-8000-000000000000"),
    ).toBeNull();
  });

  it("frees the time so it can be booked again", async () => {
    const { service, appointment } = await setup();
    await service.cancel(appointment.id);
    await expect(
      service.create(
        createAppointmentSchema.parse({
          ...valid,
          vehicle: { vin: "1HGCM82630000000X", licensePlate: "P2" },
          date: "2026-12-10",
          time: "14:30",
        }),
      ),
    ).resolves.toBeDefined();
  });

  it("keeps the cancelled appointment in the list", async () => {
    const { service, appointment } = await setup();
    await service.cancel(appointment.id);
    const listed = await service.list({ date: "2026-12-10" });
    expect(listed.map((a) => [a.id, a.status])).toEqual([
      [appointment.id, "DISABLED"],
    ]);
  });
});
