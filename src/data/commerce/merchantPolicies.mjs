const SKETCH_SERIES_SHIPPING_USD = "10.00";
const SKETCH_SERIES_SHIPPING_SERVICE = "Standard Shipping";
const K4_RETURN_POLICY_URL = "https://www.k4studios.com/Returns-and-Refunds";

export function getK4MerchantReturnPolicy() {
  return {
    "@type": "MerchantReturnPolicy",
    "@id": `${K4_RETURN_POLICY_URL}#policy`,
    applicableCountry: "US",
    returnPolicyCountry: "US",
    returnPolicyCategory: "https://schema.org/MerchantReturnNotPermitted",
    merchantReturnLink: K4_RETURN_POLICY_URL,
  };
}

export function getSketchOfferShippingDetails() {
  return {
    "@type": "OfferShippingDetails",
    name: SKETCH_SERIES_SHIPPING_SERVICE,
    shippingLabel: SKETCH_SERIES_SHIPPING_SERVICE,
    shippingRate: {
      "@type": "MonetaryAmount",
      value: SKETCH_SERIES_SHIPPING_USD,
      currency: "USD",
    },
    shippingDestination: {
      "@type": "DefinedRegion",
      addressCountry: "US",
    },
    deliveryTime: {
      "@type": "ShippingDeliveryTime",
      handlingTime: {
        "@type": "QuantitativeValue",
        minValue: 2,
        maxValue: 5,
        unitCode: "DAY",
      },
      transitTime: {
        "@type": "QuantitativeValue",
        minValue: 3,
        maxValue: 7,
        unitCode: "DAY",
      },
    },
  };
}

