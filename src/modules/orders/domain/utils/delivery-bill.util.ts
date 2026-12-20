/** The retry key of a delivery's bill: the bill opened at dispatch and the settlement both find it by this. */
export const dispatchKey = (orderId: string) => `delivery-dispatch:${orderId}`;
