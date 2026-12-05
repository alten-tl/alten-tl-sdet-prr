import { expect, test } from "@playwright/test";

test("appointments API: create, list and delete", async ({ request }) => {
  const suffix = Date.now().toString().slice(-8);
  const created = await request.post("/api/v1/appointments", {
    data: {
      customer: { name: "E2E Customer", timezone: "America/Bogota" },
      vehicle: {
        vin: `E2E${suffix}`.padEnd(17, "0"),
        licensePlate: `E${suffix}`,
      },
      date: "2026-12-15",
      time: "10:00",
    },
  });
  expect(created.status()).toBe(201);
  const { id } = await created.json();

  const list = await request.get("/api/v1/appointments");
  expect((await list.json()).some((a: { id: string }) => a.id === id)).toBe(
    true,
  );

  expect((await request.delete(`/api/v1/appointments/${id}`)).status()).toBe(
    204,
  );
});

test("appointments API: overlap is rejected and an existing customer can book again", async ({
  request,
}) => {
  const suffix = Date.now().toString().slice(-8);
  const date = "2032-06-01";
  const vehicle = (n: number) => ({
    vin: `E2E${suffix}${n}`.padEnd(17, "0"),
    licensePlate: `E${suffix.slice(-6)}${n}`,
  });
  const ids: string[] = [];

  try {
    const first = await request.post("/api/v1/appointments", {
      data: {
        customer: { name: "E2E Overlap", timezone: "America/Bogota" },
        vehicle: vehicle(1),
        date,
        time: "14:30",
      },
    });
    expect(first.status()).toBe(201);
    const firstBody = await first.json();
    ids.push(firstBody.id);

    for (const time of ["14:30", "14:45"]) {
      const clash = await request.post("/api/v1/appointments", {
        data: {
          customerId: firstBody.customer.id,
          vehicle: vehicle(2),
          date,
          time,
        },
      });
      expect(clash.status()).toBe(409);
      expect((await clash.json()).message).toBe("Time slot already booked");
    }

    const next = await request.post("/api/v1/appointments", {
      data: {
        customerId: firstBody.customer.id,
        vehicle: vehicle(3),
        date,
        time: "15:00",
      },
    });
    expect(next.status()).toBe(201);
    const nextBody = await next.json();
    ids.push(nextBody.id);
    expect(nextBody.customer.id).toBe(firstBody.customer.id);
  } finally {
    for (const id of ids) await request.delete(`/api/v1/appointments/${id}`);
  }
});
