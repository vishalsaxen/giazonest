// e-Swap helpers shared by the Sellers page, the shop and the admin console.
import { rupees } from "./product-fields.js?v=dev";

export const DEALS = { cash: "Cash only", swap: "Swap only", both: "Cash or swap" };
// What a buyer reads as the price: "₹4,500", "₹4,500 or swap" or "Swap only".
export const swapPrice = (x) => x.deal === "swap" ? "Swap only" : `${rupees(x.price)}${x.deal === "both" ? " or swap" : ""}`;
