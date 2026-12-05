# Automotive Inspection Appointment Application

A local REST API for managing automotive inspection appointments. It emulates an AWS Lambda CRUD backend without API Gateway. The HTTP adapter is provided by **Serverless Framework Offline**, and the persistence adapter uses the local `automotive_appointments` PostgreSQL database through Docker Compose.

## Quick start

Requires Node.js 20+ and Docker.

```bash
npm install
cp .env.example .env
npm run db:up
npm run dev
```

## Database automotive_appointments

![alt text](/docs/schemma_db.png "Database schema")

DBeaver visualization of the database schema.

The API is available at `http://localhost:3000/api/v1/appointments`.

## Endpoints

| Method | Path                       | Description                                    | Success |
| ------ | -------------------------- | ---------------------------------------------- | ------- |
| GET    | `/api/v1/appointments`     | List appointments                              | 200     |
| GET    | `/api/v1/appointments/:id` | Get an appointment                             | 200     |
| POST   | `/api/v1/appointments`     | Book an appointment (new or existing customer) | 201     |
| PUT    | `/api/v1/appointments/:id` | Update `date`, `time`, `comments` or `status`  | 200     |
| DELETE | `/api/v1/appointments/:id` | Delete an appointment                          | 204     |

Request/response schemas, validation rules and error responses are in the [API documentation](#api-documentation).

### Create

```bash
curl -X POST http://localhost:3000/api/v1/appointments \
  -H 'content-type: application/json' \
  -d '{
    "customer": { "name": "Ana Pérez", "timezone": "America/Bogota", "address": "Calle 1 # 2-3" },
    "vehicle": { "vin": "1HGCM82633A004352", "licensePlate": "ABC123", "color": "Red", "year": 2020, "model": "Accord" },
    "date": "2026-12-15",
    "time": "09:30",
    "comments": "First inspection"
  }'
```

To book for an **existing customer**, send `customerId` (the `customer.id` returned in any appointment) instead of `customer`. Send exactly one of the two:

```bash
curl -X POST http://localhost:3000/api/v1/appointments \
  -H 'content-type: application/json' \
  -d '{
    "customerId": "<customer-id>",
    "vehicle": { "vin": "1HGCM82633A004353", "licensePlate": "XYZ789" },
    "date": "2026-12-15",
    "time": "10:00"
  }'
```

### Availability rules

The agenda is global: every appointment lasts **30 minutes** (from `time` up to, but not including, `time + 30 min`) and two `ENABLED` appointments cannot overlap, whatever the customer or vehicle.

- `14:30` blocks `14:30`–`15:00`: booking `14:15`, `14:30` or `14:45` is rejected; `14:00` and `15:00` are allowed.
- `DISABLED` appointments do not occupy time.
- `PUT` applies the same rule when it changes `date` or `time`, or sets `status` back to `ENABLED`.

| Status                                       | When                                                         |
| -------------------------------------------- | ------------------------------------------------------------ |
| 400                                          | Invalid body, or both/neither of `customerId` and `customer` |
| 404                                          | `customerId` does not exist                                  |
| 409 `Time slot already booked`               | The interval overlaps another `ENABLED` appointment          |
| 409 `Duplicate vehicle license plate or VIN` | The license plate belongs to another vehicle                 |

A rejected booking stores nothing (no customer, vehicle or appointment).

### Update

```bash
curl -X PUT http://localhost:3000/api/v1/appointments/<id> \
  -H 'content-type: application/json' \
  -d '{ "status": "DISABLED" }'
```

`status` is `ENABLED` (default) or `DISABLED`.

## API documentation

The OpenAPI 3 contract is generated from the same Zod schemas that validate requests, so it cannot drift from the API. With `npm run dev` running:

- Swagger UI: http://localhost:3000/api/docs
- OpenAPI JSON: http://localhost:3000/api/docs/openapi.json

To import it into Insomnia or Postman, use **Import from URL** with the JSON address above

## Tests

```bash
npm test                  # unit (Vitest)
npm run test:integration  # Jest + PostgreSQL (needs npm run db:up)
npm run test:e2e          # Playwright; starts the API if it is not running
npm run test:all
```

Run `npx playwright install` once before the first e2e run. Lint with `npm run lint`.
