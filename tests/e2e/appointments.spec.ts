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
