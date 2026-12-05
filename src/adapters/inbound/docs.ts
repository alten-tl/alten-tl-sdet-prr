import { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { buildOpenApiDocument } from "./openapi";

const SWAGGER_UI_VERSION = "5";

const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Automotive Inspection Appointments API</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@${SWAGGER_UI_VERSION}/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@${SWAGGER_UI_VERSION}/swagger-ui-bundle.js"></script>
  <script>window.ui = SwaggerUIBundle({ url: '/api/docs/openapi.json', dom_id: '#swagger-ui' });</script>
</body>
</html>`;

export async function handler(
  event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> {
  if (event.httpMethod !== "GET")
    return {
      statusCode: 405,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "Method not allowed" }),
    };
  if (event.path?.endsWith("/openapi.json")) {
    return {
      statusCode: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(buildOpenApiDocument()),
    };
  }
  return {
    statusCode: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
    body: html,
  };
}
