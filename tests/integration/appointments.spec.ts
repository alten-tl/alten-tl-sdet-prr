import { afterAll, afterEach, describe, expect, it, jest } from "@jest/globals";
import { Pool } from "pg";
import type { APIGatewayProxyEvent } from "aws-lambda";

process.env.DATABASE_URL ??=
  "postgres://app:app@localhost:5432/automotive_appointments";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
afterAll(async () => {
  await pool.end();
});
/** Appointments can only be cancelled through the API, so tests remove their rows directly. */
const purge = (ids: string[]) =>
  pool.query("DELETE FROM appointment WHERE id = ANY($1::uuid[])", [ids]);

const event = (
  httpMethod: string,
  body?: unknown,
  id?: string,
  query?: Record<string, string>,
  path = `/api/v1/appointments${id ? `/${id}` : ""}`,
) =>
  ({
    httpMethod,
    path,
    body: body ? JSON.stringify(body) : null,
    pathParameters: id ? { id } : null,
    queryStringParameters: query ?? null,
  }) as unknown as APIGatewayProxyEvent;

const unique = () =>
  `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-12);
const payload = (date = "2026-12-15") => {
  const s = unique();
  return {
    customer: { name: "Ana Pérez", timezone: "America/Bogota" },
    vehicle: { vin: `1HGCM${s}`.padEnd(17, "0"), licensePlate: s.slice(-8) },
    date,
    time: "09:30",
  };
};

describe("appointments handler + PostgreSQL (requires npm run db:up)", () => {
  it("creates, reads, updates and deletes (logically) an appointment", async () => {
    const { handler } = await import("../../src/adapters/inbound/lambda");
    const created = await handler(event("POST", payload()));
    expect(created.statusCode).toBe(201);
    const appointment = JSON.parse(created.body);
    try {
      expect(appointment).toMatchObject({
        date: "2026-12-15",
        time: "09:30",
        status: "ENABLED",
      });

      const read = await handler(event("GET", undefined, appointment.id));
      expect(JSON.parse(read.body).vehicle.vin).toBe(appointment.vehicle.vin);

      const updated = await handler(
        event("PUT", { comments: "updated" }, appointment.id),
      );
      expect(JSON.parse(updated.body).comments).toBe("updated");

      expect(
        (await handler(event("DELETE", undefined, appointment.id))).statusCode,
      ).toBe(204);
      const afterDelete = await handler(
        event("GET", undefined, appointment.id),
      );
      expect(afterDelete.statusCode).toBe(200);
      expect(JSON.parse(afterDelete.body).status).toBe("DISABLED");
    } finally {
      await purge([appointment.id]);
    }
  });

  it("rejects an invalid payload with 400", async () => {
    const { handler } = await import("../../src/adapters/inbound/lambda");
    expect((await handler(event("POST", { date: "nope" }))).statusCode).toBe(
      400,
    );
  });

  it("returns 400 with details and logs the error when the body is not valid JSON", async () => {
    const { handler } = await import("../../src/adapters/inbound/lambda");
    const warn = jest
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);
    const bad = {
      httpMethod: "POST",
      path: "/api/v1/appointments",
      body: '{ "date": "2026-12-15", }',
      pathParameters: null,
    } as unknown as APIGatewayProxyEvent;

    const res = await handler(bad);

    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body).details).toMatch(/Malformed JSON body/);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Malformed JSON body"),
    );
    warn.mockRestore();
  });

  it("filters the list by date and validates the query", async () => {
    const { handler } = await import("../../src/adapters/inbound/lambda");
    const target = JSON.parse(
      (await handler(event("POST", payload("2031-03-17")))).body,
    );
    const other = JSON.parse(
      (await handler(event("POST", payload("2031-03-18")))).body,
    );
    try {
      const filtered = await handler(
        event("GET", undefined, undefined, { date: "2031-03-17" }),
      );
      expect(filtered.statusCode).toBe(200);
      const ids = JSON.parse(filtered.body).map((a: { id: string }) => a.id);
      expect(ids).toContain(target.id);
      expect(ids).not.toContain(other.id);

      const empty = await handler(
        event("GET", undefined, undefined, { date: "2031-03-19" }),
      );
      expect(JSON.parse(empty.body)).toEqual([]);

      const invalid = await handler(
        event("GET", undefined, undefined, { date: "nope" }),
      );
      expect(invalid.statusCode).toBe(400);
    } finally {
      await purge([target.id, other.id]);
    }
  });
});

describe("booking for a customer and overlap rules (requires npm run db:up)", () => {
  const created: string[] = [];
  const call = async (...args: Parameters<typeof event>) => {
    const { handler } = await import("../../src/adapters/inbound/lambda");
    const res = await handler(event(...args));
    return {
      status: res.statusCode,
      body: res.body ? JSON.parse(res.body) : null,
    };
  };
  const unique = () =>
    `${Date.now()}${Math.floor(Math.random() * 100000)}`.slice(-12);
  const booking = (date: string, time: string, ref: object = {}) => {
    const s = unique();
    return {
      customer: { name: `Overlap ${s}`, timezone: "America/Bogota" },
      vehicle: { vin: `1HGCM${s}`.padEnd(17, "0"), licensePlate: s.slice(-8) },
      date,
      time,
      ...ref,
    };
  };
  const book = async (date: string, time: string, ref?: object) => {
    const res = await call("POST", booking(date, time, ref));
    if (res.status === 201) created.push(res.body.id);
    return res;
  };
  const count = async (sql: string, params: unknown[] = []) =>
    Number((await pool.query(sql, params)).rows[0].count);

  afterEach(async () => {
    const ids = created.splice(0);
    if (ids.length) await purge(ids);
  });

  it("books for an existing customer without creating another one", async () => {
    const first = await book("2032-05-10", "10:00");
    const before = await count("SELECT count(*) FROM customer");

    const second = await book("2032-05-10", "10:30", {
      customer: undefined,
      customerId: first.body.customer.id,
    });

    expect(second.status).toBe(201);
    expect(second.body.customer.id).toBe(first.body.customer.id);
    expect(await count("SELECT count(*) FROM customer")).toBe(before);
  });

  it("returns 404 for an unknown customerId and persists nothing", async () => {
    const attempt = booking("2032-05-11", "10:00", {
      customer: undefined,
      customerId: "6f1b1f0e-0000-4000-8000-000000000000",
    });
    const res = await call("POST", attempt);
    expect(res.status).toBe(404);
    expect(res.body.message).toBe("Customer not found");
    expect(
      await count("SELECT count(*) FROM vehicle WHERE vin = $1", [
        attempt.vehicle.vin,
      ]),
    ).toBe(0);
  });

  it.each([
    [
      "both customerId and customer",
      { customerId: "6f1b1f0e-0000-4000-8000-000000000000" },
    ],
    ["a non-UUID customerId", { customer: undefined, customerId: "123" }],
    ["neither", { customer: undefined }],
  ])("returns 400 when the request has %s", async (_name, ref) => {
    expect(
      (await call("POST", booking("2032-05-12", "10:00", ref))).status,
    ).toBe(400);
  });

  it.each(["10:00", "10:15", "10:29", "09:45", "09:31"])(
    "returns 409 and stores nothing when %s overlaps an existing 10:00 appointment",
    async (time) => {
      await book("2032-05-13", "10:00");
      const attempt = booking("2032-05-13", time);
      const res = await call("POST", attempt);

      expect(res.status).toBe(409);
      expect(res.body.message).toBe("Time slot already booked");
      expect(
        await count("SELECT count(*) FROM vehicle WHERE vin = $1", [
          attempt.vehicle.vin,
        ]),
      ).toBe(0);
      expect(
        await count("SELECT count(*) FROM customer WHERE name = $1", [
          attempt.customer.name,
        ]),
      ).toBe(0);
    },
  );

  it("allows back-to-back appointments", async () => {
    await book("2032-05-14", "10:00");
    expect((await book("2032-05-14", "10:30")).status).toBe(201);
    expect((await book("2032-05-14", "09:30")).status).toBe(201);
  });

  it("rejects an overlap across midnight", async () => {
    await book("2032-05-15", "23:45");
    expect((await book("2032-05-16", "00:00")).status).toBe(409);
  });

  it("lets a DISABLED appointment free its time", async () => {
    const first = await book("2032-05-17", "10:00");
    await call("PUT", { status: "DISABLED" }, first.body.id);
    expect((await book("2032-05-17", "10:00")).status).toBe(201);
  });

  it("applies the same rule on PUT", async () => {
    const a = await book("2032-05-18", "10:00");
    const b = await book("2032-05-18", "12:00");

    const moved = await call("PUT", { time: "10:15" }, b.body.id);
    expect(moved.status).toBe(409);
    expect((await call("GET", undefined, b.body.id)).body.time).toBe("12:00");

    await call("PUT", { status: "DISABLED" }, a.body.id);
    await book("2032-05-18", "10:00");
    expect((await call("PUT", { status: "ENABLED" }, a.body.id)).status).toBe(
      409,
    );

    expect((await call("PUT", { comments: "ok" }, b.body.id)).status).toBe(200);
    expect(
      (await call("PUT", { date: "2032-05-18", time: "12:00" }, b.body.id))
        .status,
    ).toBe(200);
  });

  it("accepts only one of two simultaneous bookings for the same or overlapping time", async () => {
    for (const [t1, t2] of [
      ["11:00", "11:00"],
      ["14:00", "14:15"],
    ]) {
      const [x, y] = await Promise.all([
        book("2032-05-19", t1),
        book("2032-05-19", t2),
      ]);
      expect([x.status, y.status].sort()).toEqual([201, 409]);
    }
  });

  it("keeps the duplicate vehicle conflict distinct from the slot conflict", async () => {
    const first = await book("2032-05-20", "10:00");
    const dup = booking("2032-05-20", "12:00");
    dup.vehicle.licensePlate = first.body.vehicle.licensePlate;
    const res = await call("POST", dup);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe("Duplicate vehicle license plate or VIN");
  });
});

describe("cancelling appointments (requires npm run db:up)", () => {
  const created: string[] = [];
  const call = async (...args: Parameters<typeof event>) => {
    const { handler } = await import("../../src/adapters/inbound/lambda");
    const res = await handler(event(...args));
    return {
      status: res.statusCode,
      body: res.body ? JSON.parse(res.body) : null,
    };
  };
  const cancel = (id: string, method = "POST") =>
    call(method, undefined, id, undefined, `/api/v1/appointments/${id}/cancel`);
  const unique = () =>
    `${Date.now()}${Math.floor(Math.random() * 100000)}`.slice(-12);
  const book = async (date: string, time: string) => {
    const s = unique();
    const res = await call("POST", {
      customer: { name: `Cancel ${s}`, timezone: "America/Bogota" },
      vehicle: { vin: `1HGCM${s}`.padEnd(17, "0"), licensePlate: s.slice(-8) },
      date,
      time,
    });
    expect(res.status).toBe(201);
    created.push(res.body.id);
    return res.body;
  };
  const wait = () => new Promise((r) => setTimeout(r, 20));

  afterEach(async () => {
    const ids = created.splice(0);
    if (ids.length) await purge(ids);
  });

  it("cancels an appointment: DISABLED, refreshed updatedAt, nothing else changes", async () => {
    const appointment = await book("2032-07-01", "10:00");
    await wait();

    const res = await cancel(appointment.id);

    expect(res.status).toBe(200);
    expect(res.body.status).toBe("DISABLED");
    expect(Date.parse(res.body.updatedAt)).toBeGreaterThan(
      Date.parse(appointment.updatedAt),
    );
    expect(res.body).toEqual({
      ...appointment,
      status: "DISABLED",
      updatedAt: res.body.updatedAt,
    });
    expect((await call("GET", undefined, appointment.id)).body).toEqual(
      res.body,
    );
  });

  it("returns 409 when it is already cancelled and leaves updatedAt alone", async () => {
    const appointment = await book("2032-07-02", "10:00");
    const first = await cancel(appointment.id);
    await wait();

    const second = await cancel(appointment.id);

    expect(second.status).toBe(409);
    expect(second.body.message).toBe("Appointment already cancelled");
    expect((await call("GET", undefined, appointment.id)).body.updatedAt).toBe(
      first.body.updatedAt,
    );
  });

  it("returns 404 for an unknown id, 400 for a malformed id and 405 for other methods", async () => {
    expect((await cancel("6f1b1f0e-0000-4000-8000-000000000000")).status).toBe(
      404,
    );
    expect((await cancel("not-a-uuid")).status).toBe(400);
    const appointment = await book("2032-07-03", "10:00");
    expect((await cancel(appointment.id, "PUT")).status).toBe(405);
    expect((await cancel(appointment.id, "GET")).status).toBe(405);
  });

  it("DELETE is logical: 204, the record stays DISABLED, repeating it gives 409", async () => {
    const appointment = await book("2032-07-04", "10:00");
    await wait();

    expect((await call("DELETE", undefined, appointment.id)).status).toBe(204);

    const kept = await call("GET", undefined, appointment.id);
    expect(kept.status).toBe(200);
    expect(kept.body.status).toBe("DISABLED");
    expect(Date.parse(kept.body.updatedAt)).toBeGreaterThan(
      Date.parse(appointment.updatedAt),
    );
    const again = await call("DELETE", undefined, appointment.id);
    expect(again.status).toBe(409);
    expect(again.body.message).toBe("Appointment already cancelled");
    expect(
      (await call("DELETE", undefined, "6f1b1f0e-0000-4000-8000-000000000000"))
        .status,
    ).toBe(404);
  });

  it("frees the time and keeps the cancelled appointment in the list", async () => {
    const appointment = await book("2032-07-05", "10:00");
    await cancel(appointment.id);

    await book("2032-07-05", "10:00");

    const listed = await call("GET", undefined, undefined, {
      date: "2032-07-05",
    });
    const statuses = Object.fromEntries(
      listed.body.map((a: { id: string; status: string }) => [a.id, a.status]),
    );
    expect(statuses[appointment.id]).toBe("DISABLED");
    expect(Object.values(statuses).sort()).toEqual(["DISABLED", "ENABLED"]);
  });

  it("two simultaneous cancels give one 200 and one 409", async () => {
    const appointment = await book("2032-07-06", "10:00");
    const [x, y] = await Promise.all([
      cancel(appointment.id),
      cancel(appointment.id),
    ]);
    expect([x.status, y.status].sort()).toEqual([200, 409]);
  });
});
