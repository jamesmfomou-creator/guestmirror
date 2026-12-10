/**
 * The model's way of saying a field was not visible on the listing ("Non
 * fourni", "N/A", "Non disponible"...): no value, never shown as one.
 */
export function isPlaceholderValue(s: string): boolean {
  return /^\s*(non (fourni|disponible|visible|indiqu[ée]e?|renseign[ée]e?|communiqu[ée]e?|pr[ée]cis[ée]e?)|inconnu|n\/?a|aucun|-+|—)\s*\.?\s*$/i.test(s);
}
