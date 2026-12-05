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
    details: z
      .unknown()
      .optional()
      .openapi({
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
    summary: "Create an appointment (and its customer and vehicle)",
    request: { body: { required: true, ...json(createAppointmentSchema) } },
    responses: {
      201: { description: "Created", ...json(appointmentResponseSchema) },
      400: error("Invalid JSON body or validation failed"),
      409: error("Duplicate vehicle license plate or VIN"),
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
    request: {
      params: idParam,
      body: { required: true, ...json(updateAppointmentSchema) },
    },
    responses: {
      200: { description: "Updated", ...json(appointmentResponseSchema) },
      400: error("Invalid id, JSON body or validation failed"),
      404: error("Appointment not found"),
      500: error("Internal server error"),
    },
  });
  registry.registerPath({
    method: "delete",
    path: `${base}/{id}`,
    tags,
    summary: "Delete an appointment",
    request: { params: idParam },
    responses: {
      204: { description: "Deleted" },
      400: error("Invalid appointment id"),
      404: error("Appointment not found"),
      500: error("Internal server error"),
    },
  });

  return new OpenApiGeneratorV3(registry.definitions).generateDocument({
    openapi: "3.0.3",
    info: {
      title: "Automotive Inspection Appointments API",
      version: "1.0.0",
      description:
        "Any other HTTP method on these paths returns 405 with the ErrorResponse body.",
    },
    servers: [{ url: "http://localhost:3000" }],
  });
}
