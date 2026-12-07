// Fixed codes only. Never include buyer details, provider responses, or error text.
export const CHECKOUT_ERROR_STAGES = Object.freeze({
  config: 'Loading checkout configuration',
  quote: 'Calculating shipping and tax',
  paypal_setup: 'Loading PayPal',
  paypal_open: 'Opening PayPal',
  paypal_capture: 'Capturing PayPal payment',
  paypal_error: 'PayPal SDK',
  card_open: 'Opening card checkout',
  card_capture: 'Capturing card payment',
  card_error: 'Card SDK',
  card_validation: 'Validating card information',
});

export function checkoutErrorAlert(value) {
  if (!value || !Object.hasOwn(CHECKOUT_ERROR_STAGES, value.stage)) return null;
  const eventId = String(value.eventId || '');
  if (!/^(?:[1-9]\d{0,15}|test:[a-f0-9-]{36})$/.test(eventId)) return null;
  const occurredAt = new Date(value.occurredAt);
  if (!Number.isFinite(occurredAt.getTime())) return null;
  return {
    notificationType: 'merchant_checkout_error',
    mode: 'live',
    eventId,
    stage: value.stage,
    occurredAt: occurredAt.toISOString(),
    page: '/cart',
    imageIds: [...new Set((Array.isArray(value.imageIds) ? value.imageIds : [])
      .filter(id => typeof id === 'string' && /^i-[a-zA-Z0-9_-]{1,80}$/.test(id)))].slice(0, 50),
    test: eventId.startsWith('test:'),
  };
}
