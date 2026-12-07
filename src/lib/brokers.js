/* Freight brokers live in pur_settings. The list is `brokers`; older data only has the
   single `broker` (Charlie), so fall back to that until the list is saved once. */
export function brokerList(settings) {
  const list = (settings.brokers || []).filter((b) => b && (b.name || b.email));
  if (list.length) return list;
  const one = settings.broker;
  return one && (one.name || one.email) ? [one] : [];
}

// The broker a truck was booked with, by the name saved on it, else the first one.
export function brokerFor(settings, name) {
  const list = brokerList(settings);
  return list.find((b) => b.name === name) || (name ? { name } : list[0]) || {};
}
