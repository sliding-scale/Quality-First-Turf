import { formatPhone } from "./fields";

/** The company phone as a customer should read it: a stored "+19095617291" becomes "(909) 561-7291". Anything else is left as typed. */
export function customerPhone(raw: string): string {
  return /^\+1\d{10}$/.test(raw.trim()) ? formatPhone(raw) : raw.trim();
}
