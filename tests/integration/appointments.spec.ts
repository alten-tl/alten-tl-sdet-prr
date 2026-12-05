import { describe, expect, it, jest } from "@jest/globals";
import type { APIGatewayProxyEvent } from "aws-lambda";

process.env.DATABASE_URL ??=
  "postgres://app:app@localhost:5432/automotive_appointments";

const event = (
  httpMethod: string,
  body?: unknown,
  id?: string,
  query?: Record<string, string>,
) =>
  ({
    httpMethod,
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
  it("creates, reads, updates and deletes an appointment", async () => {
    const { handler } = await import("../../src/adapters/inbound/lambda");
    const created = await handler(event("POST", payload()));
    expect(created.statusCode).toBe(201);
    const appointment = JSON.parse(created.body);
    expect(appointment).toMatchObject({
      date: "2026-12-15",
      time: "09:30",
      status: "ENABLED",
    });

    const read = await handler(event("GET", undefined, appointment.id));
    expect(JSON.parse(read.body).vehicle.vin).toBe(appointment.vehicle.vin);

    const updated = await handler(
      event("PUT", { status: "DISABLED" }, appointment.id),
    );
    expect(JSON.parse(updated.body).status).toBe("DISABLED");

    expect(
      (await handler(event("DELETE", undefined, appointment.id))).statusCode,
    ).toBe(204);
    expect(
      (await handler(event("GET", undefined, appointment.id))).statusCode,
    ).toBe(404);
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
      await handler(event("DELETE", undefined, target.id));
      await handler(event("DELETE", undefined, other.id));
    }
  });
});
