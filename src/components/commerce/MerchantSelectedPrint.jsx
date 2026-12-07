import React from 'react';
import {getCatalogProductsForSeries} from '../../data/commerce/catalog.js';
import {getSizeCount} from '../../data/editionPolicy.js';
import {formatCurrency} from '../../lib/commerce/cart.js';

export default function MerchantSelectedPrint({initialProductKey, displaySeries, excludeSizes, editionStates, engrainedProduct, productQuantities, setProductQuantity, onAdd}) {
  const ordinaryProducts = displaySeries.flatMap(series => getCatalogProductsForSeries(series,
    excludeSizes?.[series] || [], editionStates?.[series]?.artistProofsBySize || {}));
  if (engrainedProduct) ordinaryProducts.push(engrainedProduct);
  const requestedProduct = ordinaryProducts.find(product => product.productKey === initialProductKey);
  const selectedOffer = (requestedProduct ? { product: requestedProduct, productKey: requestedProduct.productKey,
      seriesLabel: requestedProduct.seriesLabel, size: requestedProduct.size, finish: requestedProduct.finish,
      price: requestedProduct.unitPrice, currency: requestedProduct.currency,
      availability: requestedProduct.editionLimit && getSizeCount(editionStates?.[requestedProduct.seriesKey]?.soldBySize, requestedProduct.size) >= requestedProduct.editionLimit
        ? 'out_of_stock' : 'in_stock', maxQuantity: Math.min(10, requestedProduct.editionLimit ? Math.max(0, requestedProduct.editionLimit - getSizeCount(editionStates?.[requestedProduct.seriesKey]?.soldBySize, requestedProduct.size)) : 10) } : null);
  const saveSelected = offer => {
    if (offer.availability !== 'in_stock') return;
    return onAdd(offer.product);
  };

  return (<section data-k4-modal-selected-print className="my-4 border border-stone-300 rounded p-4 bg-white">
              {selectedOffer ? <>
                <strong>Selected print: {selectedOffer.seriesLabel} · {selectedOffer.size} · {selectedOffer.finish}</strong>
                <p data-k4-selected-price>{formatCurrency(selectedOffer.price, selectedOffer.currency)}</p>
                <label className="mr-3">Quantity <input aria-label="Selected print quantity" type="number" min="1"
                  max={selectedOffer.maxQuantity || 1} value={productQuantities[selectedOffer.productKey] || 1}
                  onChange={event => setProductQuantity(selectedOffer.productKey, event.target.value, selectedOffer.maxQuantity || 1)}
                  className="w-14 border rounded px-1" /></label>
                <button type="button" disabled={selectedOffer.availability !== 'in_stock' || false}
                  onClick={() => saveSelected(selectedOffer)} className="rounded bg-stone-700 text-white px-4 py-2">
                  {selectedOffer.availability === 'in_stock' ? 'Add selected print to cart' : 'Selected print unavailable'}
                </button>
              </> : <p>This print option is no longer available. No replacement was selected.</p>}
            </section>);
}
