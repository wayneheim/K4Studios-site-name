import React from 'react';
import {formatCurrency} from '../../lib/commerce/cart.js';
export default function SharedSelectedPrintPurchase({offer, productQuantities, setProductQuantity, onAdd, errorMessage}) {
return (<section data-k4-modal-selected-print className="my-4 border border-stone-300 rounded p-4 bg-white">
              {offer ? <>
                <strong>Selected print: {offer.seriesLabel} · {offer.size} · {offer.finish}</strong>
                <p data-k4-selected-price>{formatCurrency(offer.price, offer.currency)}</p>
                <label className="mr-3">Quantity <input aria-label="Selected print quantity" type="number" min="1"
                  max={offer.maxQuantity || 1} value={productQuantities[offer.productKey] || 1}
                  onChange={event => setProductQuantity(offer.productKey, event.target.value, offer.maxQuantity || 1)}
                  className="w-14 border rounded px-1" /></label>
                <button type="button" disabled={offer.availability !== 'in_stock' || Boolean(errorMessage)}
                  onClick={() => onAdd(offer.product)} className="rounded bg-stone-700 text-white px-4 py-2">
                  {offer.availability === 'in_stock' ? 'Add selected print to cart' : 'Selected print unavailable'}
                </button>
              </> : <p>This print option is no longer available. No replacement was selected.</p>}
            </section>);
}
