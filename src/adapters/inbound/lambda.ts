import { ZodError } from "zod";
import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { Pool } from "pg";
import { AppointmentService } from "../../application/appointmentService";
import {
  AppointmentAlreadyCancelledError,
  CustomerNotFoundError,
  SlotUnavailableError,
} from "../../domain/appointment";
import {
  appointmentIdSchema,
  createAppointmentSchema,
  updateAppointmentSchema,
  listAppointmentsQuerySchema,
} from "../../application/appointmentSchemas";
import { PostgresAppointmentRepository } from "../outbound/postgresAppointmentRepository";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const service = new AppointmentService(new PostgresAppointmentRepository(pool));
const response = (
  statusCode: number,
  body: unknown,
): APIGatewayProxyResult => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});
const notFound = () => response(404, { message: "Appointment not found" });

export async function handler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  try {
    const id = event.pathParameters?.id;
    if (id && !appointmentIdSchema.safeParse(id).success)
      return response(400, { message: "Invalid appointment id" });
    const body = () => JSON.parse(event.body ?? "{}");

    if (id && (event.path ?? "").endsWith("/cancel")) {
      if (event.httpMethod !== "POST")
        return response(405, { message: "Method not allowed" });
      const cancelled = await service.cancel(id);
      return cancelled ? response(200, cancelled) : notFound();
    }

    if (event.httpMethod === "GET") {
      if (!id) {
        const filter = listAppointmentsQuerySchema.parse(
          event.queryStringParameters ?? {},
        );
        return response(200, await service.list(filter));
      }

      const item = await service.findById(id);
      return item ? response(200, item) : notFound();
    }

    if (event.httpMethod === "POST" && !id)
      return response(
        201,
        await service.create(createAppointmentSchema.parse(body())),
      );

    if (event.httpMethod === "PUT" && id) {
      const item = await service.update(
        id,
        updateAppointmentSchema.parse(body()),
      );
      return item ? response(200, item) : notFound();
    }

    // Logical delete: the appointment is kept as DISABLED.
    if (event.httpMethod === "DELETE" && id)
      return (await service.cancel(id)) ? response(204, null) : notFound();
    return response(405, { message: "Method not allowed" });
  } catch (error) {
    if (error instanceof SyntaxError) {
      console.warn(
        `[400] Malformed JSON body on ${event.httpMethod} ${event.path ?? ""}: ${error.message}`,
      );
      return response(400, {
        message: "Invalid request",
        details: `Malformed JSON body: ${error.message}`,
      });
    }

    if (error instanceof ZodError) {
      console.warn(
        `[400] Validation failed on ${event.httpMethod} ${event.path ?? ""}: ${JSON.stringify(error.issues)}`,
      );
      return response(400, {
        message: "Invalid request",
        details: error.issues,
      });
    }

    if (error instanceof CustomerNotFoundError) {
      console.warn(
        `[404] ${error.message} on ${event.httpMethod} ${event.path ?? ""}`,
      );
      return response(404, { message: error.message });
    }

    if (error instanceof AppointmentAlreadyCancelledError) {
      console.warn(
        `[409] ${error.message} on ${event.httpMethod} ${event.path ?? ""}`,
      );
      return response(409, { message: error.message });
    }

    if (error instanceof SlotUnavailableError) {
      console.warn(
        `[409] ${error.message} on ${event.httpMethod} ${event.path ?? ""}`,
      );
      return response(409, { message: error.message });
    }

    if ((error as { code?: string })?.code === "23505") {
      console.warn(
        `[409] Duplicate vehicle VIN/license plate: ${(error as Error).message}`,
      );
      return response(409, {
        message: "Duplicate vehicle license plate or VIN",
      });
    }

    console.error("[500] Unhandled error", error);
    return response(500, { message: "Internal server error" });
  }
}
