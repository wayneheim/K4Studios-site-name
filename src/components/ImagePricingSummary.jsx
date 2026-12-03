import { getStandardPrintSeries } from '../data/pricing/printSeries.js';
import { buildEngrainedCartProduct } from '../data/commerce/catalog.js';
import DisplayPreviewButton from './DisplayPreviewButton.jsx';
import './ImagePricingSummary.css';
import { SIZE_EDITION_LABEL, getEditionSummary, getSizeEditionLimit } from '../data/editionPolicy.js';

const SIGNED_SERIES = new Set(["chronicle", "legend"]);

const sizeArea = (value) => {
  const dimensions = String(value || "").match(/([\d.]+)\D+([\d.]+)/);
  return dimensions ? Number(dimensions[1]) * Number(dimensions[2]) : Number.POSITIVE_INFINITY;
};

const formatSize = (value) => String(value || "").replace(/\s*x\s*/i, " × ");
const formatPrice = (value) => `$${Number(value).toLocaleString("en-US")}`;

function getOffers(tiers) {
  return (tiers || [])
    .flatMap((tier) => (tier.pricing || []).map((offer) => ({ ...offer, seriesKey: tier.key })))
    .filter((offer) => Number.isFinite(Number(offer.price)))
    .sort((a, b) => sizeArea(a.size) - sizeArea(b.size) || Number(a.price) - Number(b.price));
}

export default function ImagePricingSummary({
  commerce,
  engrainedImage = null,
  collectionLabel,
  onOrder,
  compact = false,
  showLimited = true,
  collectionOverview = false,
  pricing = null,
  previewSource = 'pricing',
}) {
  const engrainedProduct = engrainedImage ? buildEngrainedCartProduct({
    ...engrainedImage,
    engrainedId: engrainedImage.id,
  }) : null;
  if (!engrainedProduct && (!commerce || commerce.mode !== "standard")) return null;
  const imageTitle = engrainedImage?.title || commerce?.imageTitle || "this artwork";
  const imageId = engrainedImage?.id || commerce?.imageId;

  const tiers = collectionOverview
    ? getStandardPrintSeries(pricing ? { pricing } : undefined).map(series => ({ key: series.key, pricing: series.sizes }))
    : commerce?.tiers;
  const seriesGroups = engrainedProduct ? [{
    key: "engrained",
    name: engrainedProduct.seriesLabel,
    editionLabel: engrainedProduct.edition,
    offers: [{
      seriesKey: "engrained",
      size: engrainedProduct.size,
      price: engrainedProduct.unitPrice,
    }],
  }] : getStandardPrintSeries()
    .filter((series) => showLimited || !SIGNED_SERIES.has(series.key))
    .map((series) => ({
      ...series,
      offers: getOffers(tiers?.filter((tier) => tier.key === series.key)),
    }))
    .filter((series) => series.offers.length);

  if (!seriesGroups.length) return null;

  const rowStyle = {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    gap: "1rem",
    alignItems: "start",
    padding: compact ? "0.38rem 0" : "0.48rem 0",
    textAlign: "left",
  };

  return (
    <section
      className="image-pricing-summary"
      aria-label={`Sizes and pricing for ${collectionOverview ? collectionLabel || "this collection" : imageTitle}`}
      data-pricing-scope={collectionOverview ? "collection" : "artwork"}
      style={{
        width: "100%",
        maxWidth: compact ? "34rem" : "30rem",
        margin: compact ? "1.25rem auto 1.75rem" : "1rem auto 0",
        paddingTop: compact ? 0 : "0.85rem",
        borderTop: compact ? "none" : "1px dashed rgba(200, 190, 180, 0.55)",
        color: "#756d68",
        fontFamily: "'Glegoo', serif",
        boxSizing: "border-box",
      }}
    >
      <h3 style={{
        margin: 0,
        color: "#8b817a",
        fontSize: compact ? "1rem" : "0.95rem",
        fontWeight: 400,
        letterSpacing: "0.18em",
        textAlign: "center",
        textTransform: "uppercase",
      }}>
        Sizes &amp; Pricing
      </h3>
      {collectionLabel && (
        <p style={{
          margin: "0.15rem 0 0.45rem",
          paddingBottom: "0.45rem",
          borderBottom: "1px dashed rgba(200, 190, 180, 0.55)",
          color: "#8f8985",
          fontSize: "0.78rem",
          lineHeight: 1.35,
          textAlign: "center",
        }}>
          {collectionLabel}
        </p>
      )}

      {seriesGroups.map(({ key, name, offers, editionLabel }, index) => (
        <div key={key} data-pricing-series={key} style={{
          paddingTop: index > 0 ? "0.75rem" : "0.38rem",
          marginTop: index > 0 ? "0.45rem" : 0,
          borderTop: index > 0 ? "1px dashed rgba(200, 190, 180, 0.55)" : "none",
          textAlign: "left",
        }}>
          <h4 style={{ margin: 0, color: "#716964", fontSize: "0.9rem", fontWeight: 400, lineHeight: 1.25 }}>{name}</h4>
          <div style={{ color: "#9a928d", fontSize: "0.72rem", lineHeight: 1.35 }}>
            {editionLabel || (SIGNED_SERIES.has(key) ? SIZE_EDITION_LABEL : 'Open Edition')}
          </div>
          {offers.map((offer) => (
            <div key={`${offer.seriesKey}:${offer.size}`} style={rowStyle} data-pricing-size={offer.size}>
              <div style={{ color: "#9a928d", fontSize: "0.8rem", lineHeight: 1.35 }}>
                {formatSize(offer.size)}
                {key !== "engrained" && <DisplayPreviewButton size={offer.size} imageId={imageId} source={previewSource} />}
                {SIGNED_SERIES.has(key) && <span style={{ display: 'block' }}>Edition of {getSizeEditionLimit(key, offer.size)} + 1 AP</span>}
              </div>
              <div style={{ color: "#716964", fontSize: "0.86rem", whiteSpace: "nowrap", textAlign: "right" }}>
                {formatPrice(offer.price)}
              </div>
            </div>
          ))}
          {SIGNED_SERIES.has(key) && <details style={{ fontSize: '0.8rem', marginTop: '0.3rem' }}>
            <summary title={getEditionSummary(key, offers.map(offer => offer.size)).tooltip}>{getEditionSummary(key, offers.map(offer => offer.size)).shorthand}</summary>
            <p>{collectionOverview ? 'For an artwork offered in these sizes: ' : ''}{getEditionSummary(key, offers.map(offer => offer.size)).disclosure}</p>
          </details>}
        </div>
      ))}

      <hr style={{
        margin: "0.45rem 0 0",
        border: 0,
        borderTop: "1px dashed rgba(200, 190, 180, 0.55)",
      }} />

      <div style={{ textAlign: "center", margin: compact ? "0.8rem 0 0.9rem" : "0.85rem 0 0.8rem" }}>
        <button type="button" className="image-pricing-order-button" onClick={onOrder} style={{
          border: "1px solid rgba(150, 140, 132, 0.18)",
          borderRadius: "999px",
          padding: "0.42rem 0.85rem",
          color: "#ffffff",
          cursor: "pointer",
          fontFamily: "'Glegoo', serif",
          fontSize: "0.78rem",
          lineHeight: 1.2,
        }}>
          Place Order
        </button>
      </div>
    </section>
  );
}
