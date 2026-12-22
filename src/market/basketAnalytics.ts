const eventName = 'first_add_to_basket';
let sent = false;

export function trackFirstBasketAdd() {
  const { dataLayer } = window as Window & { dataLayer?: Array<{ event: string }> };
  if (sent || !Array.isArray(dataLayer)) return;

  try {
    if (window.sessionStorage.getItem(eventName) === '1') return;
    window.sessionStorage.setItem(eventName, '1');
  } catch { /* Fall back to deduplication within the current page. */ }

  sent = true;
  dataLayer.push({ event: eventName });
}
