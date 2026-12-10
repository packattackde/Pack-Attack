type CartUpdateDetail = {
  itemCount?: number;
};

const CART_UPDATE_EVENT = 'cart:update';

export function emitCartUpdate(detail: CartUpdateDetail = {}) {
  if (typeof window === 'undefined') {
    return;
  }

  window.dispatchEvent(new CustomEvent<CartUpdateDetail>(CART_UPDATE_EVENT, { detail }));
}

export function subscribeToCartUpdates(handler: (detail: CartUpdateDetail) => void): () => void {
  if (typeof window === 'undefined') {
    return () => undefined;
  }

  const listener = (event: Event) => {
    handler((event as CustomEvent<CartUpdateDetail>).detail ?? {});
  };

  window.addEventListener(CART_UPDATE_EVENT, listener as EventListener);
  return () => window.removeEventListener(CART_UPDATE_EVENT, listener as EventListener);
}