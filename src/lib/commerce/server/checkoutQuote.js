import { calculateShipping } from "./shippingCalculator.js";
import { calculateTax } from "./taxCalculator.js";

export function calculateCheckoutQuote({ verifiedItems, destination, shippingConfig, taxConfig, promotion = null }) {
  if (!Array.isArray(verifiedItems) || verifiedItems.length === 0) throw new Error("The cart is empty.");

  const currencies = new Set(verifiedItems.map((item) => item.currency));
  if (currencies.size !== 1 || !currencies.has("USD")) throw new Error("Checkout supports USD carts only.");

  const merchandiseSubtotalCents = verifiedItems.reduce((total, item) => total + item.lineTotalCents, 0);
  const baseShipping = calculateShipping({ items: verifiedItems, destination, config: shippingConfig });
  const merchandiseDiscountCents = promotion?.merchandiseDiscountCents || 0;
  const promotionShippingDiscountCents = promotion?.shippingDiscountCents || 0;
  if (![merchandiseDiscountCents, promotionShippingDiscountCents].every((cents) => Number.isSafeInteger(cents) && cents >= 0)
    || merchandiseDiscountCents > merchandiseSubtotalCents || promotionShippingDiscountCents > baseShipping.shippingCents) throw new Error("Invalid promotion discount.");
  const combinedShippingDiscountCents = baseShipping.combinedShippingDiscountCents || 0;
  const shippingDiscountCents = combinedShippingDiscountCents + promotionShippingDiscountCents;
  const merchandiseCents = merchandiseSubtotalCents - merchandiseDiscountCents;
  const shipping = Object.freeze({ ...baseShipping, discountCents: shippingDiscountCents, shippingCents: baseShipping.shippingCents - promotionShippingDiscountCents });
  const tax = calculateTax({
    merchandiseCents,
    shippingCents: shipping.shippingCents,
    destination,
    config: taxConfig,
  });
  const totalCents = merchandiseCents + shipping.shippingCents + tax.taxCents;
  if (totalCents <= 0) throw new Error("The order total must be greater than zero for checkout.");
  if (shipping.mode !== tax.mode) throw new Error("Shipping and tax configuration modes do not match.");

  return Object.freeze({
    quoteVersion: 4,
    mode: tax.mode,
    currency: "USD",
    merchandiseCents,
    merchandiseSubtotalCents,
    merchandiseDiscountCents,
    shippingSubtotalCents: baseShipping.subtotalCents,
    shippingDiscountCents,
    combinedShippingDiscountCents,
    promotionShippingDiscountCents,
    promotion,
    shippingCents: shipping.shippingCents,
    taxCents: tax.taxCents,
    totalCents,
    shipping,
    tax,
    items: verifiedItems,
    calculatedAt: new Date().toISOString(),
  });
}

