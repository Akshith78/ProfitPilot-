import Stripe from "stripe";

export const serviceOffers = [
  {
    id: "starter",
    name: "Starter",
    description:
      "Custom responsive portfolio or landing page with contact form integration and basic SEO setup.",
    amountRupees: 1999,
    billing: "one_time",
  },
  {
    id: "pro",
    name: "Pro",
    description:
      "Full-stack web application with authentication, admin and user dashboards, database integration, and live deployment.",
    amountRupees: 4999,
    billing: "one_time",
  },
  {
    id: "ai-addon",
    name: "AI Add-On",
    description:
      "Ongoing monthly maintenance, LLM/RAG chatbot integration, or n8n workflow automation support.",
    amountRupees: 999,
    billing: "monthly",
  },
] as const;

export function findServiceOffer(id: unknown) {
  return serviceOffers.find((offer) => offer.id === id);
}

export function buildServiceCheckoutParams(
  serviceId: string,
  frontendOrigin: string,
): Stripe.Checkout.SessionCreateParams | undefined {
  const offer = findServiceOffer(serviceId);
  if (!offer) return undefined;

  const isSubscription = offer.billing === "monthly";
  const pageUrl = new URL("/services", frontendOrigin).toString();

  return {
    mode: isSubscription ? "subscription" : "payment",
    line_items: [
      {
        price_data: {
          currency: "inr",
          product_data: {
            name: offer.name,
            description: offer.description,
            metadata: { service_id: offer.id },
          },
          unit_amount: offer.amountRupees * 100,
          ...(isSubscription ? { recurring: { interval: "month" } } : {}),
        },
        quantity: 1,
      },
    ],
    success_url: `${pageUrl}?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${pageUrl}?checkout=cancelled#offers`,
    metadata: { service_id: offer.id },
    ...(isSubscription
      ? { subscription_data: { metadata: { service_id: offer.id } } }
      : {}),
  };
}
