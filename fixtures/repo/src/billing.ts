const stripeKey = process.env.STRIPE_SECRET_KEY;
const webhookSecret = process.env["STRIPE_WEBHOOK_SECRET"];

export function charge(amount) {
  return fetch("https://api.stripe.com/v1/charges", {
    headers: { Authorization: `Bearer ${stripeKey}` },
    body: new URLSearchParams({ amount, webhook: String(webhookSecret) }),
  });
}
