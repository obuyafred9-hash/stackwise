import { createPolar, webhooks } from "@polar-sh/sdk/2026-10";

interface AssetBinding {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS: AssetBinding;
  POLAR_ACCESS_TOKEN: string;
  POLAR_WEBHOOK_SECRET: string;
  POLAR_PRODUCT_ID: string;
}

interface CheckoutRequest {
  email?: string;
  externalCustomerId?: string;
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === "POST" && url.pathname === "/api/checkout") {
      try {
        let body: CheckoutRequest = {};
        if (request.headers.get("content-type")?.includes("application/json")) {
          body = await request.json() as CheckoutRequest;
        }

        const polar = createPolar({
          accessToken: env.POLAR_ACCESS_TOKEN,
        });

        const checkout = await polar.checkouts.create({
          products: [env.POLAR_PRODUCT_ID],
          customerEmail: body.email,
          externalCustomerId: body.externalCustomerId,
          successUrl: `${url.origin}/?checkout_id={CHECKOUT_ID}`,
        });

        return json({ url: checkout.url });
      } catch (error) {
        console.error("Failed to create Polar checkout", error);
        return json(
          { error: "Unable to create checkout session." },
          500,
        );
      }
    }

    if (request.method === "POST" && url.pathname === "/api/webhooks/polar") {
      try {
        const rawBody = await request.text();
        const headers: Record<string, string> = {};
        request.headers.forEach((value, key) => {
          headers[key] = value;
        });

        const event = await webhooks.validateEvent(
          rawBody,
          headers,
          env.POLAR_WEBHOOK_SECRET,
        );

        switch (event.type) {
          case "order.paid":
            console.log("Verified Polar event", {
              type: event.type,
              orderId: event.data.id,
              customerId: event.data.customerId,
            });
            // TODO: Sync the paid order and customer entitlement in your database.
            break;
          case "customer.state_changed":
            console.log("Verified Polar event", {
              type: event.type,
              customerId: event.data.id,
            });
            // TODO: Sync the customer's current state and entitlements in your database.
            break;
          case "subscription.active":
            console.log("Verified Polar event", {
              type: event.type,
              subscriptionId: event.data.id,
              customerId: event.data.customerId,
            });
            // TODO: Activate the subscription entitlement for this customer.
            break;
          case "subscription.revoked":
            console.log("Verified Polar event", {
              type: event.type,
              subscriptionId: event.data.id,
              customerId: event.data.customerId,
            });
            // TODO: Revoke the subscription entitlement for this customer.
            break;
          default:
            console.log("Verified unhandled Polar event", { type: event.type });
        }

        return new Response(null, { status: 200 });
      } catch (error) {
        if (error instanceof webhooks.PolarWebhookVerificationError) {
          console.warn("Rejected Polar webhook: signature verification failed");
          return json({ error: "Webhook verification failed." }, 403);
        }

        console.error("Failed to process Polar webhook", error);
        return json({ error: "Unable to process webhook." }, 400);
      }
    }

    return env.ASSETS.fetch(request);
  },
};
