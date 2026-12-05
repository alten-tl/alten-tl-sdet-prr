import {
  OpenAPIRegistry,
  OpenApiGeneratorV3,
} from "@asteasolutions/zod-to-openapi";
import { z } from "zod";
import {
  appointmentIdSchema,
  createAppointmentSchema,
  customerSchema,
  updateAppointmentSchema,
  vehicleSchema,
  listAppointmentsQuerySchema,
} from "../../application/appointmentSchemas";

export const appointmentResponseSchema = z
  .object({
    id: z.string().uuid(),
    customer: customerSchema.extend({ id: z.string().uuid() }),
    vehicle: vehicleSchema.extend({ id: z.string().uuid() }),
    date: z.string().openapi({ example: "2026-12-15" }),
    time: z.string().openapi({ example: "09:30" }),
    comments: z.string().optional(),
    status: z.enum(["ENABLED", "DISABLED"]),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .openapi("Appointment");

const errorResponseSchema = z
  .object({
    message: z.string().openapi({ example: "Invalid request" }),
    details: z.unknown().optional().openapi({
      description: "Zod issues (array) or a malformed-JSON message (string)",
    }),
  })
  .openapi("ErrorResponse");

const idParam = z.object({
  id: appointmentIdSchema.openapi({
    param: { name: "id", in: "path" },
    description: "Appointment UUID",
  }),
});
const json = <T extends z.ZodTypeAny>(schema: T) => ({
  content: { "application/json": { schema } },
});
const error = (description: string) => ({
  description,
  ...json(errorResponseSchema),
});

export function buildOpenApiDocument() {
  const registry = new OpenAPIRegistry();
  const tags = ["Appointments"];
  const base = "/api/v1/appointments";

  registry.registerPath({
    method: "get",
    path: base,
    tags,
    summary: "List appointments",
    request: { query: listAppointmentsQuerySchema },
    responses: {
      200: {
        description: "Appointments",
        ...json(z.array(appointmentResponseSchema)),
      },
      400: error("Invalid parmas or validation failed"),
      500: error("Internal server error"),
    },
  });
  registry.registerPath({
    method: "post",
    path: base,
    tags,
    summary: "Book an appointment for a new or an existing customer",
    description:
      "Send either `customerId` (existing customer) or `customer` (created with the appointment), never both. Every appointment lasts 30 minutes, from `time` up to but not including `time + 30 min`; a booking that overlaps another ENABLED appointment is rejected.",
    request: { body: { required: true, ...json(createAppointmentSchema) } },
    responses: {
      201: { description: "Created", ...json(appointmentResponseSchema) },
      400: error(
        "Invalid JSON body or validation failed (including both or neither of customerId and customer)",
      ),
      404: error("Customer not found (unknown customerId)"),
      409: error(
        "Time slot already booked (overlaps another ENABLED appointment), or duplicate vehicle license plate or VIN. The message tells them apart",
      ),
      500: error("Internal server error"),
    },
  });
  registry.registerPath({
    method: "get",
    path: `${base}/{id}`,
    tags,
    summary: "Get an appointment",
    request: { params: idParam },
    responses: {
      200: { description: "Appointment", ...json(appointmentResponseSchema) },
      400: error("Invalid appointment id"),
      404: error("Appointment not found"),
      500: error("Internal server error"),
    },
  });
  registry.registerPath({
    method: "put",
    path: `${base}/{id}`,
    tags,
    summary: "Update date, time, comments or status",
    description:
      "Changing `date` or `time`, or setting `status` back to ENABLED, is rejected with 409 when the 30-minute interval overlaps another ENABLED appointment.",
    request: {
      params: idParam,
      body: { required: true, ...json(updateAppointmentSchema) },
    },
    responses: {
      200: { description: "Updated", ...json(appointmentResponseSchema) },
      400: error("Invalid id, JSON body or validation failed"),
      404: error("Appointment not found"),
      409: error(
        "Time slot already booked (overlaps another ENABLED appointment)",
      ),
      500: error("Internal server error"),
    },
  });
  registry.registerPath({
    method: "post",
    path: `${base}/{id}/cancel`,
    tags,
    summary: "Cancel an appointment",
    description:
      "Sets `status` to DISABLED and refreshes `updatedAt`; the record is kept and its time slot is released. The request body is ignored.",
    request: { params: idParam },
    responses: {
      200: {
        description: "Cancelled appointment (status DISABLED)",
        ...json(appointmentResponseSchema),
      },
      400: error("Invalid appointment id"),
      404: error("Appointment not found"),
      409: error("Appointment already cancelled"),
      500: error("Internal server error"),
    },
  });
  registry.registerPath({
    method: "delete",
    path: `${base}/{id}`,
    tags,
    summary: "Delete an appointment (logical delete)",
    description:
      "Logical delete: behaves exactly like `POST /api/v1/appointments/{id}/cancel`. The appointment is kept with status DISABLED (a later GET returns it) and the response has no body.",
    request: { params: idParam },
    responses: {
      204: { description: "Cancelled (kept as DISABLED)" },
      400: error("Invalid appointment id"),
      404: error("Appointment not found"),
      409: error("Appointment already cancelled"),
      500: error("Internal server error"),
    },
  });

  return new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: "3.0.3",
    info: {
      title: "Automotive Inspection Appointments API",
      version: "1.0.0",
      description:
        "Appointments last 30 minutes and cannot overlap (global agenda). Any other HTTP method on these paths returns 405 with the ErrorResponse body.",
    },
    servers: [{ url: "http://localhost:3000" }],
  });
}
